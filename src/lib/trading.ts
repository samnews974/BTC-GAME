import { and, desc, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { positions, signals, wallets, type Position, type Wallet } from "@/db/schema";
import { getSpotPrice } from "@/lib/market";
import {
  COLLATERAL_PRESETS,
  DURATIONS,
  FEE_RATE,
  LEVERAGES,
  LIQUIDATION_FEE_RATE,
  MANUAL_CLOSE_DELAY_SEC,
  MAX_COLLATERAL,
  MAX_HOLDING_SEC,
  MAX_LEVERAGE,
  MAX_PROFIT_MULTIPLE,
  MIN_COLLATERAL,
  SYMBOL,
  computeOutcome,
  liquidationMove,
  type Outcome,
  type Side,
} from "@/lib/rules";

export {
  COLLATERAL_PRESETS,
  DURATIONS,
  FEE_RATE,
  LEVERAGES,
  LIQUIDATION_FEE_RATE,
  MANUAL_CLOSE_DELAY_SEC,
  MAX_COLLATERAL,
  MAX_HOLDING_SEC,
  MAX_LEVERAGE,
  MAX_PROFIT_MULTIPLE,
  MIN_COLLATERAL,
  SYMBOL,
  capMovePct,
  computeOutcome,
  liquidationMove,
  liquidationMovePct,
  profitCurve,
} from "@/lib/rules";
export type { Outcome, Side } from "@/lib/rules";

const SIGNAL_HORIZON_SEC = 30;

/** Prix spot d'une liste de marchés — un appel réseau par symbole distinct. */
async function spotPricesFor(symbols: string[]): Promise<Map<string, number>> {
  const unique = [...new Set(symbols.filter((s) => Boolean(s)))];
  const map = new Map<string, number>();
  await Promise.all(
    unique.map(async (symbol) => {
      try {
        const { price } = await getSpotPrice(symbol);
        map.set(symbol, price);
      } catch {
        // symbole ignoré : la position sera réglée au prochain cycle
      }
    }),
  );
  return map;
}

/* ------------------------------------------------------------------ */
/* Portefeuilles                                                      */
/* ------------------------------------------------------------------ */

export function randomAddress(): string {
  const hex = "0123456789abcdef";
  let out = "0x";
  for (let i = 0; i < 40; i += 1) out += hex[Math.floor(Math.random() * 16)];
  return out;
}

export async function listWallets(): Promise<Wallet[]> {
  return db.select().from(wallets).where(eq(wallets.isActive, true)).orderBy(desc(wallets.createdAt));
}

export async function getOrCreateDemoWallet(): Promise<Wallet> {
  const existing = await db.select().from(wallets).where(eq(wallets.isDemo, true)).limit(1);
  if (existing[0]) return existing[0];
  const inserted = await db
    .insert(wallets)
    .values({
      address: randomAddress(),
      label: "Wallet démo",
      network: "demo",
      balance: 10000,
      isDemo: true,
    })
    .returning();
  return inserted[0];
}

export async function connectWallet(params: {
  address: string;
  label?: string;
  network?: string;
}): Promise<Wallet> {
  const address = params.address.toLowerCase();
  const existing = await db.select().from(wallets).where(eq(wallets.address, address)).limit(1);
  if (existing[0]) {
    await db.update(wallets).set({ isActive: true, updatedAt: new Date() }).where(eq(wallets.id, existing[0].id));
    return existing[0];
  }
  const inserted = await db
    .insert(wallets)
    .values({
      address,
      label: params.label ?? "Wallet Web3",
      network: params.network ?? "ethereum",
      balance: 10000,
      isDemo: false,
    })
    .returning();
  return inserted[0];
}

export async function resetWallet(walletId: number): Promise<Wallet> {
  await db.delete(positions).where(eq(positions.walletId, walletId));
  const updated = await db
    .update(wallets)
    .set({ balance: 10000, totalPnl: 0, wins: 0, losses: 0, updatedAt: new Date() })
    .where(eq(wallets.id, walletId))
    .returning();
  return updated[0];
}

export async function fundWallet(walletId: number, amount: number): Promise<Wallet> {
  const updated = await db
    .update(wallets)
    .set({ balance: sql`${wallets.balance} + ${amount}`, updatedAt: new Date() })
    .where(eq(wallets.id, walletId))
    .returning();
  return updated[0];
}

/* ------------------------------------------------------------------ */
/* Signaux                                                             */
/* ------------------------------------------------------------------ */

/**
 * Évalue les signaux arrivés à échéance : la cible à 30 s a-t-elle été touchée ?
 * Alimente le taux de réussite du moteur de prédiction.
 */
export async function resolvePendingSignals(): Promise<{
  resolved: number;
  total: number;
  hits: number;
  accuracy: number;
}> {
  const pending = await db
    .select()
    .from(signals)
    .where(
      and(
        isNull(signals.resolvedAt),
        lte(signals.createdAt, new Date(Date.now() - (SIGNAL_HORIZON_SEC + 15) * 1000)),
      ),
    )
    .limit(200);

  if (pending.length > 0) {
    const priceMap = await spotPricesFor(pending.map((s) => s.symbol));
    for (const signal of pending) {
      const price = priceMap.get(signal.symbol);
      if (price === undefined) continue;
      const hit = signal.direction === "HAUSSE" ? price >= signal.target : price <= signal.target;
      await db
        .update(signals)
        .set({ resolvedPrice: price, resolvedAt: new Date(), hit })
        .where(eq(signals.id, signal.id));
    }
  }

  const resolvedRows = await db
    .select({ hit: signals.hit })
    .from(signals)
    .where(isNotNull(signals.resolvedAt))
    .limit(2000);

  const total = resolvedRows.length;
  const hits = resolvedRows.filter((row) => row.hit).length;

  return { resolved: pending.length, total, hits, accuracy: total > 0 ? (hits / total) * 100 : 0 };
}

/* ------------------------------------------------------------------ */
/* Positions                                                           */
/* ------------------------------------------------------------------ */

export async function openPosition(params: {
  walletId: number;
  symbol: string;
  side: Side;
  collateral: number;
  leverage: number;
  durationSec: number;
  entryPrice: number;
  confidenceAtEntry?: number;
  predictionAtEntry?: string;
}): Promise<{ position: Position; wallet: Wallet }> {
  const collateral = Math.min(
    MAX_COLLATERAL,
    Math.max(MIN_COLLATERAL, Number(params.collateral.toFixed(2))),
  );
  const leverage = LEVERAGES.includes(params.leverage) ? params.leverage : 500;
  const durationSec = DURATIONS.includes(params.durationSec) ? params.durationSec : 30;
  const now = new Date();

  return db.transaction(async (tx) => {
    const walletRows = await tx.select().from(wallets).where(eq(wallets.id, params.walletId)).limit(1);
    const wallet = walletRows[0];
    if (!wallet) throw new Error("WALLET_NOT_FOUND");
    if (wallet.balance < collateral) throw new Error("INSUFFICIENT_BALANCE");

    // Une seule position ouverte par marché (règle Strike 1001x).
    const existing = await tx
      .select({ id: positions.id })
      .from(positions)
      .where(
        and(
          eq(positions.walletId, wallet.id),
          eq(positions.symbol, params.symbol),
          eq(positions.status, "open"),
        ),
      )
      .limit(1);
    if (existing.length > 0) throw new Error("POSITION_ALREADY_OPEN");

    const inserted = await tx
      .insert(positions)
      .values({
        walletId: wallet.id,
        symbol: params.symbol,
        side: params.side,
        collateral,
        leverage,
        durationSec,
        entryPrice: params.entryPrice,
        expiresAt: new Date(now.getTime() + durationSec * 1000),
        confidenceAtEntry: params.confidenceAtEntry ?? null,
        predictionAtEntry: params.predictionAtEntry ?? null,
        openedAt: now,
      })
      .returning();

    const updatedWallet = await tx
      .update(wallets)
      .set({ balance: sql`${wallets.balance} - ${collateral}`, updatedAt: now })
      .where(eq(wallets.id, wallet.id))
      .returning();

    return { position: inserted[0], wallet: updatedWallet[0] };
  });
}

/** Clôture une position à un prix donné et crédite le portefeuille. */
async function settlePosition(
  position: Position,
  exitPrice: number,
  closeReason: "expiry" | "manual" | "liquidation" | "maxprofit",
): Promise<{ position: Position; wallet: Wallet }> {
  const outcome = computeOutcome({
    side: position.side as Side,
    collateral: position.collateral,
    leverage: position.leverage,
    entryPrice: position.entryPrice,
    exitPrice,
    closeReason,
  });

  return db.transaction(async (tx) => {
    const updated = await tx
      .update(positions)
      .set({
        exitPrice,
        grossPnl: outcome.profit - outcome.fee,
        fee: outcome.fee,
        netPnl: outcome.netPnl,
        profitCapped: outcome.capped,
        liquidated: outcome.liquidated,
        status: outcome.status,
        closeReason: outcome.closeReason,
        closedAt: new Date(),
      })
      .where(and(eq(positions.id, position.id), eq(positions.status, "open")))
      .returning();

    const credit = position.collateral + outcome.netPnl;
    const updatedWallets = await tx
      .update(wallets)
      .set({
        balance: sql`greatest(0, ${wallets.balance} + ${credit})`,
        totalPnl: sql`${wallets.totalPnl} + ${outcome.netPnl}`,
        wins: outcome.netPnl > 0 ? sql`${wallets.wins} + 1` : sql`${wallets.wins}`,
        losses: outcome.netPnl <= 0 ? sql`${wallets.losses} + 1` : sql`${wallets.losses}`,
        updatedAt: new Date(),
      })
      .where(eq(wallets.id, position.walletId))
      .returning();

    return { position: updated[0] ?? position, wallet: updatedWallets[0] };
  });
}

/**
 * Règle les positions ouvertes : échéance dépassée, gain plafonné à 10× ou
 * liquidation — exactement les trois déclencheurs automatiques du produit.
 */
export async function settleOpenPositions(): Promise<number> {
  const open = await db
    .select()
    .from(positions)
    .where(eq(positions.status, "open"))
    .limit(50);

  if (open.length === 0) return 0;

  // Chaque position est réglée au prix de son propre marché.
  const priceMap = await spotPricesFor(open.map((p) => p.symbol));
  let settled = 0;
  const now = Date.now();

  for (const position of open) {
    const price = priceMap.get(position.symbol);
    if (price === undefined) continue;
    const outcome = computeOutcome({
      side: position.side as Side,
      collateral: position.collateral,
      leverage: position.leverage,
      entryPrice: position.entryPrice,
      exitPrice: price,
    });
    const expired = new Date(position.expiresAt).getTime() <= now;
    const tooLong = (now - new Date(position.openedAt).getTime()) / 1000 >= MAX_HOLDING_SEC;

    if (outcome.liquidated) {
      await settlePosition(position, price, "liquidation");
      settled += 1;
    } else if (outcome.capped) {
      await settlePosition(position, price, "maxprofit");
      settled += 1;
    } else if (expired || tooLong) {
      await settlePosition(position, price, "expiry");
      settled += 1;
    }
  }
  return settled;
}

export async function manualClose(
  positionId: number,
): Promise<{ position: Position; wallet: Wallet }> {
  const rows = await db.select().from(positions).where(eq(positions.id, positionId)).limit(1);
  const position = rows[0];
  if (!position) throw new Error("POSITION_NOT_FOUND");
  if (position.status !== "open") throw new Error("ALREADY_CLOSED");

  const ageSec = (Date.now() - new Date(position.openedAt).getTime()) / 1000;
  if (ageSec < MANUAL_CLOSE_DELAY_SEC) throw new Error("TOO_EARLY");

  const { price } = await getSpotPrice(position.symbol || "BTCUSDT");
  const settled = await settlePosition(position, price, "manual");
  return { position: settled.position, wallet: settled.wallet };
}

export type PositionStats = {
  total: number;
  open: number;
  wins: number;
  losses: number;
  winRate: number;
  realizedPnl: number;
  fees: number;
  bestTrade: number;
  worstTrade: number;
  volume: number;
};

export type PositionView = {
  id: number;
  side: Side;
  symbol: string;
  collateral: number;
  leverage: number;
  size: number;
  durationSec: number;
  entryPrice: number;
  exitPrice: number | null;
  liquidationPrice: number;
  profitAtCap: number;
  grossPnl: number | null;
  fee: number;
  netPnl: number | null;
  status: Position["status"];
  profitCapped: boolean;
  liquidated: boolean;
  closeReason: string | null;
  confidenceAtEntry: number | null;
  predictionAtEntry: string | null;
  openedAt: string;
  expiresAt: string;
  closedAt: string | null;
  ageSec: number;
  remainingSec: number;
  movePct: number | null;
};

export function toPositionView(position: Position, nowMs = Date.now()): PositionView {
  const openedAtMs = new Date(position.openedAt).getTime();
  const expiresAtMs = new Date(position.expiresAt).getTime();
  const refPrice = position.exitPrice;
  const movePct =
    refPrice && position.entryPrice
      ? (((position.side === "fall" ? -1 : 1) * (refPrice - position.entryPrice)) /
          position.entryPrice) *
        100
      : null;
  const liqMove = (1 - LIQUIDATION_FEE_RATE) / position.leverage;
  const liquidationPrice =
    position.side === "rise"
      ? position.entryPrice * (1 - liqMove)
      : position.entryPrice * (1 + liqMove);

  return {
    id: position.id,
    side: position.side as Side,
    symbol: position.symbol,
    collateral: position.collateral,
    leverage: position.leverage,
    size: position.collateral * position.leverage,
    durationSec: position.durationSec,
    entryPrice: position.entryPrice,
    exitPrice: position.exitPrice,
    liquidationPrice,
    profitAtCap: MAX_PROFIT_MULTIPLE * position.collateral,
    grossPnl: position.grossPnl,
    fee: position.fee,
    netPnl: position.netPnl,
    status: position.status,
    profitCapped: position.profitCapped,
    liquidated: position.liquidated,
    closeReason: position.closeReason,
    confidenceAtEntry: position.confidenceAtEntry,
    predictionAtEntry: position.predictionAtEntry,
    openedAt: new Date(openedAtMs).toISOString(),
    expiresAt: new Date(expiresAtMs).toISOString(),
    closedAt: position.closedAt ? new Date(position.closedAt).toISOString() : null,
    ageSec: Math.max(0, (nowMs - openedAtMs) / 1000),
    remainingSec: position.status === "open" ? Math.max(0, (expiresAtMs - nowMs) / 1000) : 0,
    movePct,
  };
}

export type PortfolioPayload = {
  wallet: Wallet;
  openPositions: PositionView[];
  history: PositionView[];
  stats: PositionStats;
};

export async function getPortfolio(walletId: number): Promise<PortfolioPayload> {
  await settleOpenPositions();
  const rows = await db
    .select()
    .from(positions)
    .where(eq(positions.walletId, walletId))
    .orderBy(desc(positions.openedAt))
    .limit(120);
  const walletRows = await db.select().from(wallets).where(eq(wallets.id, walletId)).limit(1);
  const wallet = walletRows[0];

  const nowMs = Date.now();
  const views = rows.map((row) => toPositionView(row, nowMs));
  const openPositions = views.filter((v) => v.status === "open");
  const closed = views.filter((v) => v.status !== "open");
  const realizedPnl = closed.reduce((acc, v) => acc + (v.netPnl ?? 0), 0);
  const wins = closed.filter((v) => (v.netPnl ?? 0) > 0).length;
  const losses = closed.filter((v) => (v.netPnl ?? 0) <= 0).length;

  return {
    wallet,
    openPositions,
    history: closed.slice(0, 40),
    stats: {
      total: views.length,
      open: openPositions.length,
      wins,
      losses,
      winRate: closed.length ? (wins / closed.length) * 100 : 0,
      realizedPnl,
      fees: closed.reduce((acc, v) => acc + v.fee, 0),
      bestTrade: closed.reduce((acc, v) => Math.max(acc, v.netPnl ?? 0), 0),
      worstTrade: closed.reduce((acc, v) => Math.min(acc, v.netPnl ?? 0), 0),
      volume: closed.reduce((acc, v) => acc + v.size, 0),
    },
  };
}
