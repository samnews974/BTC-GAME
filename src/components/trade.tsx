"use client";

import { useState } from "react";
import type { PositionView } from "@/lib/trading";
import {
  COLLATERAL_PRESETS,
  DURATIONS,
  FEE_RATE,
  LEVERAGES,
  LIQUIDATION_FEE_RATE,
  MANUAL_CLOSE_DELAY_SEC,
  MAX_COLLATERAL,
  MAX_PROFIT_MULTIPLE,
  MIN_COLLATERAL,
  computeOutcome,
  liquidationMove,
} from "@/lib/rules";
import { fmtClock, fmtPct, fmtPrice, fmtSignedUsd, fmtUsd, shortAddress } from "@/lib/format";

export type WalletView = {
  id: number;
  address: string;
  label: string;
  network: string;
  balance: number;
  totalPnl: number;
  wins: number;
  losses: number;
  isDemo: boolean;
  createdAt: string;
};

type Side = "rise" | "fall";

/* --------------------------- Ticket d'ordre --------------------------- */

export function OrderTicket({
  symbol,
  marketLabel,
  price,
  target,
  direction,
  confidence,
  collateral,
  onCollateralChange,
  leverage,
  onLeverageChange,
  duration,
  onDurationChange,
  side,
  onSideChange,
  onTrade,
  busy,
  disabled,
  error,
  balance,
  blockedByOpenPosition,
}: {
  symbol: string;
  marketLabel: string;
  price: number;
  target: number;
  direction: "HAUSSE" | "BAISSE";
  confidence: number;
  collateral: number;
  onCollateralChange: (value: number) => void;
  leverage: number;
  onLeverageChange: (value: number) => void;
  duration: number;
  onDurationChange: (value: number) => void;
  side: Side;
  onSideChange: (value: Side) => void;
  onTrade: (side: Side) => void;
  busy: boolean;
  disabled: boolean;
  error: string | null;
  balance: number;
  blockedByOpenPosition: boolean;
}) {
  const size = collateral * leverage;
  const maxProfit = MAX_PROFIT_MULTIPLE * collateral;
  const liqMove = liquidationMove(leverage);
  const liqPrice = side === "rise" ? price * (1 - liqMove) : price * (1 + liqMove);
  const estimate = computeOutcome({
    side,
    collateral,
    leverage,
    entryPrice: price,
    exitPrice: target,
  });

  return (
    <section className="rounded-xl border border-line bg-panel">
      <header className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
        <h2 className="text-[12px] font-semibold tracking-wide text-[#f2f4f7]">Ordre</h2>
        <div className="flex gap-1 text-[11px]">
          <span className="rounded-md bg-mint/15 px-2 py-0.5 font-medium text-mint">Market</span>
          <span className="cursor-not-allowed rounded-md px-2 py-0.5 text-muted/60" title="Indisponible en 1001x">
            Limit
          </span>
        </div>
      </header>

      <div className="space-y-3.5 p-3.5">
        {/* Direction */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onSideChange("rise")}
            className={`rounded-lg border py-2.5 text-[13px] font-semibold transition ${
              side === "rise"
                ? "border-mint bg-mint text-[#08090b]"
                : "border-line bg-panel2 text-muted hover:border-mint/50 hover:text-mint"
            }`}
          >
            LONG ▲
          </button>
          <button
            type="button"
            onClick={() => onSideChange("fall")}
            className={`rounded-lg border py-2.5 text-[13px] font-semibold transition ${
              side === "fall"
                ? "border-danger bg-danger text-[#08090b]"
                : "border-line bg-panel2 text-muted hover:border-danger/50 hover:text-danger"
            }`}
          >
            SHORT ▼
          </button>
        </div>

        {/* Collatéral */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="collateral" className="text-[11px] tracking-wide text-muted uppercase">
              Collatéral (USDT)
            </label>
            <span className="text-[11px] text-muted">
              {MIN_COLLATERAL}–{MAX_COLLATERAL} $
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <input
              id="collateral"
              type="number"
              min={MIN_COLLATERAL}
              max={MAX_COLLATERAL}
              value={collateral}
              onChange={(event) => onCollateralChange(Number(event.target.value))}
              className="min-w-[92px] flex-1 rounded-lg border border-line bg-panel2 px-3 py-2 font-mono text-sm text-[#f2f4f7] outline-none focus:border-mint"
            />
            {COLLATERAL_PRESETS.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => onCollateralChange(value)}
                className={`shrink-0 rounded-lg border px-2.5 py-2 text-[11px] font-medium transition ${
                  collateral === value
                    ? "border-mint text-mint"
                    : "border-line text-muted hover:border-mint/50 hover:text-mint"
                }`}
              >
                {value}
              </button>
            ))}
          </div>
        </div>

        {/* Levier */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] tracking-wide text-muted uppercase">Levier</span>
            <span className="text-[11px] text-mint">×{leverage}</span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {LEVERAGES.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => onLeverageChange(value)}
                className={`rounded-lg border py-1.5 text-[11px] font-medium transition ${
                  leverage === value
                    ? "border-mint bg-mint/15 text-mint"
                    : "border-line bg-panel2 text-muted hover:border-mint/50 hover:text-mint"
                }`}
              >
                {value}×
              </button>
            ))}
          </div>
        </div>

        {/* Durée */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] tracking-wide text-muted uppercase">Durée</span>
            <span className="text-[11px] text-muted">max 24 h</span>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {DURATIONS.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => onDurationChange(value)}
                className={`rounded-lg border py-1.5 text-[11px] font-medium transition ${
                  duration === value
                    ? "border-mint bg-mint/15 text-mint"
                    : "border-line bg-panel2 text-muted hover:border-mint/50 hover:text-mint"
                }`}
              >
                {value < 60 ? `${value}s` : `${value / 60}m`}
              </button>
            ))}
          </div>
        </div>

        {/* Estimations */}
        <div className="space-y-1.5 rounded-lg border border-line bg-panel2/60 p-2.5 text-[12px]">
          <Row label="Taille du position" value={`$ ${fmtUsd(size, 2)}`} />
          <Row
            label={`Gain maximum (×${MAX_PROFIT_MULTIPLE})`}
            value={`$ ${fmtUsd(maxProfit, 2)}`}
            tone="mint"
          />
          <Row label="Frais sur profit" value={`${(FEE_RATE * 100).toFixed(0)} %`} />
          <Row
            label={`Liquidation (${(liqMove * 100).toFixed(3)} %)`}
            value={fmtPrice(liqPrice)}
            tone="danger"
          />
          <Row
            label={`Payout à la cible (${direction.toLowerCase()} ${confidence.toFixed(0)} %)`}
            value={`$ ${fmtUsd(estimate.payout, 2)}`}
            tone={estimate.netPnl >= 0 ? "mint" : "danger"}
          />
        </div>

        <button
          type="button"
          onClick={() => onTrade(side)}
          disabled={busy || disabled || blockedByOpenPosition}
          className={`w-full rounded-lg py-3 text-[14px] font-bold tracking-wide transition disabled:cursor-not-allowed disabled:opacity-40 ${
            side === "rise"
              ? "bg-mint text-[#08090b] hover:brightness-110"
              : "bg-danger text-[#08090b] hover:brightness-110"
          }`}
        >
          {busy
            ? "Exécution…"
            : blockedByOpenPosition
              ? `Position ${marketLabel} déjà ouverte`
              : disabled
                ? "Connectez un wallet"
                : `${side === "rise" ? "LONG" : "SHORT"} ${marketLabel} · $${fmtUsd(collateral, 2)}`}
        </button>

        {error ? <p className="text-[11.5px] text-danger">{translateError(error)}</p> : null}

        <p className="text-[10.5px] leading-relaxed text-muted/70">
          Collatéral isolé, une seule position par marché. Clôture automatique au gain maximum, à la
          liquidation ou à l&apos;échéance. Frais de liquidation{" "}
          {(LIQUIDATION_FEE_RATE * 100).toFixed(0)} % du collatéral.
        </p>
      </div>
    </section>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "mint" | "danger" }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted">{label}</span>
      <span
        className={`font-mono ${
          tone === "mint" ? "text-mint" : tone === "danger" ? "text-danger" : "text-[#f2f4f7]"
        }`}
      >
        {value}
      </span>
    </div>
  );
}

function translateError(code: string): string {
  switch (code) {
    case "INSUFFICIENT_BALANCE":
      return "Solde insuffisant pour couvrir le collatéral.";
    case "POSITION_ALREADY_OPEN":
      return "Une position est déjà ouverte sur ce marché (règle 1001x).";
    case "TOO_EARLY":
      return "Clôture manuelle possible après 5 secondes.";
    case "INVALID_AMOUNT":
      return `Le collatéral doit être compris entre ${MIN_COLLATERAL} et ${MAX_COLLATERAL} $.`;
    case "WALLET_NOT_FOUND":
      return "Wallet introuvable.";
    case "Réseau indisponible":
      return "Réseau indisponible — réessayez.";
    default:
      return code;
  }
}

/* ------------------------------ Portefeuille ------------------------------ */

export function WalletBar({
  wallets,
  activeId,
  onSelect,
  onConnectBrowser,
  onConnectAddress,
  onFund,
  onReset,
  busy,
}: {
  wallets: WalletView[];
  activeId: number | null;
  onSelect: (id: number) => void;
  onConnectBrowser: () => void;
  onConnectAddress: (address: string) => void;
  onFund: () => void;
  onReset: () => void;
  busy: boolean;
}) {
  const [manual, setManual] = useState("");
  const active = wallets.find((w) => w.id === activeId) ?? null;

  return (
    <div className="rounded-xl border border-line bg-panel p-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] tracking-wide text-muted uppercase">Solde de trading</span>
        <span className="font-mono text-sm text-[#f2f4f7]">
          {fmtUsd(active?.balance ?? 0, 2)} <span className="text-muted">USDT</span>
        </span>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {wallets.map((wallet) => (
          <button
            key={wallet.id}
            type="button"
            onClick={() => onSelect(wallet.id)}
            title={wallet.address}
            className={`rounded-md border px-2 py-1 text-[10.5px] transition ${
              wallet.id === activeId
                ? "border-mint text-mint"
                : "border-line text-muted hover:border-mint/50 hover:text-mint"
            }`}
          >
            {wallet.label} · {shortAddress(wallet.address)}
          </button>
        ))}
        {wallets.length === 0 ? (
          <span className="text-[11px] text-muted">Aucun wallet — trading simulé.</span>
        ) : null}
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={onConnectBrowser}
          disabled={busy || wallets.length >= 3}
          className="rounded-md bg-mint px-2.5 py-1.5 text-[11px] font-semibold text-[#08090b] transition hover:brightness-110 disabled:opacity-40"
        >
          Connecter
        </button>
        <button
          type="button"
          onClick={() => setManual((v) => (v ? "" : manual || "0x"))}
          className="rounded-md border border-line px-2.5 py-1.5 text-[11px] text-muted transition hover:border-mint/50 hover:text-mint"
        >
          Adresse
        </button>
        {active ? (
          <>
            <button
              type="button"
              onClick={onFund}
              disabled={busy}
              className="rounded-md border border-line px-2.5 py-1.5 text-[11px] text-muted transition hover:border-mint/50 hover:text-mint"
            >
              +1 000 $
            </button>
            <button
              type="button"
              onClick={onReset}
              disabled={busy}
              className="rounded-md border border-line px-2.5 py-1.5 text-[11px] text-muted transition hover:border-danger/60 hover:text-danger"
            >
              Reset
            </button>
          </>
        ) : null}
      </div>

      {manual.startsWith("0x") ? (
        <div className="mt-2 flex gap-1.5">
          <input
            value={manual.startsWith("0x") ? manual : ""}
            onChange={(event) => setManual(event.target.value)}
            placeholder="0x…"
            className="flex-1 rounded-md border border-line bg-panel2 px-2 py-1.5 font-mono text-[11px] text-[#f2f4f7] outline-none focus:border-mint"
          />
          <button
            type="button"
            onClick={() => {
              if (manual.trim().length > 4) onConnectAddress(manual.trim());
              setManual("");
            }}
            disabled={busy}
            className="rounded-md border border-mint px-2.5 py-1.5 text-[11px] text-mint disabled:opacity-40"
          >
            Lier
          </button>
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------- Positions ------------------------------- */

function StatusBadge({ position }: { position: PositionView }) {
  const map: Record<string, { label: string; className: string }> = {
    open: { label: "OUVERTE", className: "border-mint/50 text-mint" },
    won: { label: "GAGNÉE", className: "border-mint/50 text-mint" },
    lost: { label: "PERDUE", className: "border-danger/50 text-danger" },
    liquidated: { label: "LIQUIDÉE", className: "border-danger text-danger" },
  };
  const badge = map[position.status] ?? map.open;
  return (
    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium tracking-wide ${badge.className}`}>
      {badge.label}
    </span>
  );
}

export function PositionsTable({
  positions,
  prices,
  onClose,
  busyId,
}: {
  positions: PositionView[];
  prices: Record<string, number>;
  onClose: (id: number) => void;
  busyId: number | null;
}) {
  if (positions.length === 0) {
    return (
      <p className="py-4 text-center text-[12px] text-muted">
        Aucune position ouverte — choisissez un sens et validez l&apos;ordre.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] text-left text-[12px]">
        <thead className="text-[10px] tracking-wider text-muted uppercase">
          <tr>
            <th className="py-2 pr-3">Marché</th>
            <th className="py-2 pr-3">Sens</th>
            <th className="py-2 pr-3">Taille</th>
            <th className="py-2 pr-3">Entrée</th>
            <th className="py-2 pr-3">Liquidation</th>
            <th className="py-2 pr-3">P&amp;L</th>
            <th className="py-2 pr-3">Payout</th>
            <th className="py-2 pr-3">Temps</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody className="font-mono">
          {positions.map((position) => {
            const price = prices[position.symbol] ?? position.entryPrice;
            const outcome = computeOutcome({
              side: position.side,
              collateral: position.collateral,
              leverage: position.leverage,
              entryPrice: position.entryPrice,
              exitPrice: price,
            });
            const progress = Math.min(100, (position.ageSec / position.durationSec) * 100);
            const canClose = position.ageSec >= MANUAL_CLOSE_DELAY_SEC;
            const up = position.side === "rise";
            const positive = outcome.netPnl >= 0;
            return (
              <tr key={position.id} className="border-t border-line align-middle">
                <td className="py-2 pr-3">
                  <span className="font-sans font-semibold text-[#f2f4f7]">
                    {position.symbol.replace("USDT", "")}
                  </span>
                </td>
                <td className={`py-2 pr-3 font-semibold ${up ? "text-mint" : "text-danger"}`}>
                  {up ? "LONG" : "SHORT"} ×{position.leverage}
                </td>
                <td className="py-2 pr-3 text-[#f2f4f7]">
                  ${fmtUsd(position.size, 2)}
                  <span className="ml-1 text-[10px] text-muted">(${fmtUsd(position.collateral, 0)})</span>
                </td>
                <td className="py-2 pr-3 text-muted">{fmtPrice(position.entryPrice)}</td>
                <td className="py-2 pr-3 text-danger/80">{fmtPrice(position.liquidationPrice)}</td>
                <td className={`py-2 pr-3 ${positive ? "text-mint" : "text-danger"}`}>
                  {fmtSignedUsd(outcome.netPnl, 2)}
                  <span className="ml-1 text-[10px] opacity-70">({fmtPct(outcome.roiPct, 1)})</span>
                </td>
                <td className="py-2 pr-3 text-[#f2f4f7]">${fmtUsd(outcome.payout, 2)}</td>
                <td className="py-2 pr-3">
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] text-muted">{fmtClock(position.remainingSec)}</span>
                    <span className="h-1 w-16 overflow-hidden rounded-full bg-line">
                      <span
                        className="block h-full rounded-full bg-mint transition-all"
                        style={{ width: `${progress}%` }}
                      />
                    </span>
                  </div>
                </td>
                <td className="py-2 text-right">
                  <button
                    type="button"
                    onClick={() => onClose(position.id)}
                    disabled={!canClose || busyId === position.id}
                    className="rounded border border-line px-2 py-1 text-[11px] text-muted transition hover:border-mint hover:text-mint disabled:opacity-35"
                  >
                    {busyId === position.id
                      ? "…"
                      : canClose
                        ? "Clôturer"
                        : `${Math.ceil(MANUAL_CLOSE_DELAY_SEC - position.ageSec)}s`}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function HistoryTable({ positions }: { positions: PositionView[] }) {
  if (positions.length === 0) {
    return <p className="py-3 text-center text-[12px] text-muted">Aucun trade clôturé pour le moment.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-left text-[12px]">
        <thead className="text-[10px] tracking-wider text-muted uppercase">
          <tr>
            <th className="py-2 pr-3">Marché</th>
            <th className="py-2 pr-3">Sens</th>
            <th className="py-2 pr-3">Taille</th>
            <th className="py-2 pr-3">Entrée</th>
            <th className="py-2 pr-3">Sortie</th>
            <th className="py-2 pr-3">Var</th>
            <th className="py-2 pr-3">Frais</th>
            <th className="py-2 pr-3">Payout</th>
            <th className="py-2 pr-3">P&amp;L</th>
            <th className="py-2">Statut</th>
          </tr>
        </thead>
        <tbody className="font-mono">
          {positions.map((position) => (
            <tr key={position.id} className="border-t border-line">
              <td className="py-2 pr-3 font-sans font-semibold text-[#f2f4f7]">
                {position.symbol.replace("USDT", "")}
              </td>
              <td className={`py-2 pr-3 ${position.side === "rise" ? "text-mint" : "text-danger"}`}>
                {position.side === "rise" ? "LONG" : "SHORT"} ×{position.leverage}
              </td>
              <td className="py-2 pr-3 text-[#f2f4f7]">${fmtUsd(position.size, 2)}</td>
              <td className="py-2 pr-3 text-muted">{fmtPrice(position.entryPrice)}</td>
              <td className="py-2 pr-3 text-muted">{position.exitPrice ? fmtPrice(position.exitPrice) : "—"}</td>
              <td className="py-2 pr-3 text-[#f2f4f7]">
                {position.movePct === null ? "—" : fmtPct(position.movePct, 3)}
              </td>
              <td className="py-2 pr-3 text-muted">${fmtUsd(position.fee, 2)}</td>
              <td className="py-2 pr-3 text-[#f2f4f7]">
                ${fmtUsd((position.netPnl ?? 0) + position.collateral, 2)}
              </td>
              <td className={`py-2 pr-3 ${(position.netPnl ?? 0) >= 0 ? "text-mint" : "text-danger"}`}>
                {fmtSignedUsd(position.netPnl ?? 0, 2)}
              </td>
              <td className="py-2">
                <StatusBadge position={position} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
