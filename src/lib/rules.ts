/**
 * Règles de trading « 1001x » — implémentation fidèle du produit Strike :
 *
 *   size     = collateral × leverage
 *   move     = variation de prix en faveur de la position (fraction)
 *   d        = move − 0.00002                 (les 0,002 % premiers ne paient rien)
 *   profit   = 0.97 × size × d² / (d + c)     c ≈ 0,000273
 *   profit   ≤ 10 × collateral                (gain max : la position se clôt)
 *   fee      = 5 % × profit
 *   payout   = collateral + profit − fee
 *
 *   loss     = size × variation défavorable
 *   payout   = collateral − loss
 *
 *   liquidation fee = 2 % × collateral
 *   liquidée quand   : collateral − loss − liquidation fee ≤ 0
 *   mouvement de liq : (1 − 0,02) / leverage
 *   payout           = 0
 *
 * Module pur, utilisable côté serveur comme côté client.
 */

export const MAX_LEVERAGE = 1000;
export const LEVERAGES = [100, 250, 500, 750, 1000];

export const MIN_COLLATERAL = 1;
export const MAX_COLLATERAL = 50;
export const COLLATERAL_PRESETS = [1, 5, 10, 25, 50];

export const MAX_PROFIT_MULTIPLE = 10;
export const FEE_RATE = 0.05;
export const LIQUIDATION_FEE_RATE = 0.02;
export const PRICE_FLOOR = 0.00002;
export const CURVE_C = 1_983_979 / 7_259_685_000; // ≈ 0,000273

export const MANUAL_CLOSE_DELAY_SEC = 5;
export const DURATIONS = [10, 15, 30, 60, 120, 300];
export const MAX_HOLDING_SEC = 86400;
export const SYMBOL = "BTCUSDT";
export const STARTING_BALANCE = 10000;

export type Side = "rise" | "fall";

export type Outcome = {
  /** Variation en faveur de la position, en % */
  movePct: number;
  /** Notionnel = collatéral × levier */
  size: number;
  profit: number;
  fee: number;
  loss: number;
  netPnl: number;
  payout: number;
  roiPct: number;
  capped: boolean;
  liquidated: boolean;
  status: "won" | "lost" | "liquidated";
  closeReason: "expiry" | "manual" | "liquidation" | "maxprofit";
};

/** Courbe de paiement : la part du profit linéaire augmente avec le mouvement. */
export function profitCurve(size: number, move: number): number {
  const d = move - PRICE_FLOOR;
  if (d <= 0) return 0;
  const raw = (0.97 * size * d * d) / (d + CURVE_C);
  return Math.max(0, raw);
}

/** Mouvement total nécessaire pour atteindre le gain maximum (10×). */
export function moveForMaxProfit(size: number, collateral: number): number {
  const target = Math.min(MAX_PROFIT_MULTIPLE * collateral, MAX_PROFIT_MULTIPLE * collateral);
  let lo = PRICE_FLOOR;
  let hi = 1;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (profitCurve(size, mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Mouvement défavorable qui déclenche la liquidation, en fraction. */
export function liquidationMove(leverage: number): number {
  return leverage > 0 ? (1 - LIQUIDATION_FEE_RATE) / leverage : Infinity;
}

/** Idem, en pourcentage. */
export function liquidationMovePct(leverage: number): number {
  return liquidationMove(leverage) * 100;
}

/** Variation en faveur nécessaire pour atteindre le plafond de gain, en %. */
export function capMovePct(collateral: number, leverage: number): number {
  return moveForMaxProfit(collateral * leverage, collateral) * 100;
}

export function computeOutcome(params: {
  side: Side;
  collateral: number;
  leverage: number;
  entryPrice: number;
  exitPrice: number;
  closeReason?: "expiry" | "manual" | "liquidation" | "maxprofit";
}): Outcome {
  const { side, collateral, leverage, entryPrice, exitPrice } = params;
  const size = collateral * leverage;
  const rawMove = entryPrice ? (exitPrice - entryPrice) / entryPrice : 0;
  const move = side === "rise" ? rawMove : -rawMove; // en faveur
  const adverse = -move;

  const liqMove = liquidationMove(leverage);
  const liquidated = adverse >= liqMove;

  const movePct = move * 100;
  let profit = 0;
  let fee = 0;
  let loss = 0;
  let payout = 0;
  let capped = false;
  let status: Outcome["status"] = "lost";
  let closeReason: Outcome["closeReason"] = params.closeReason ?? "expiry";

  if (liquidated) {
    profit = 0;
    fee = 0;
    loss = collateral;
    payout = 0;
    status = "liquidated";
    closeReason = "liquidation";
  } else if (move > 0) {
    const maxProfit = MAX_PROFIT_MULTIPLE * collateral;
    const rawProfit = profitCurve(size, move);
    profit = Math.min(maxProfit, rawProfit);
    capped = rawProfit >= maxProfit;
    if (capped) closeReason = "maxprofit";
    fee = profit * FEE_RATE;
    payout = collateral + profit - fee;
    // Un mouvement ≤ 0,002 % ne paie rien : le trade rend l'argent sans gain.
    status = profit > 0 ? "won" : "lost";
  } else {
    loss = size * Math.max(0, adverse);
    payout = Math.max(0, collateral - loss);
    status = "lost";
  }

  const netPnl = payout - collateral;

  return {
    movePct,
    size,
    profit,
    fee,
    loss,
    netPnl,
    payout,
    roiPct: collateral ? (netPnl / collateral) * 100 : 0,
    capped,
    liquidated,
    status,
    closeReason: liquidated ? "liquidation" : capped ? "maxprofit" : closeReason,
  };
}
