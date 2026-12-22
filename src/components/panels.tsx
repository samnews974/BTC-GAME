"use client";

import type { MarketSnapshot, MarketTicker } from "@/lib/market";
import { fmtCompact, fmtPct, fmtPrice, fmtTime, fmtUsd } from "@/lib/format";

export type SignalRow = {
  id: number;
  direction: string;
  price: number;
  confidence: number;
  target: number;
  rsi: number;
  momentum: number;
  hit: boolean | null;
  resolvedPrice: number | null;
  createdAt: string;
  source: string;
};

export type EngineStats = { resolved: number; total: number; hits: number; accuracy: number };

export function Panel({
  id,
  title,
  children,
  right,
  className = "",
  bodyClassName = "",
}: {
  id?: string;
  title: string;
  children: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section id={id} className={`scroll-mt-20 rounded-xl border border-line bg-panel ${className}`}>
      <header className="flex items-center justify-between gap-3 border-b border-line px-3.5 py-2.5">
        <h2 className="text-[11px] font-semibold tracking-wider text-muted uppercase">{title}</h2>
        {right}
      </header>
      <div className={bodyClassName || "p-3.5"}>{children}</div>
    </section>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "mint" | "danger" | "muted";
}) {
  const toneClass =
    tone === "mint"
      ? "text-mint"
      : tone === "danger"
        ? "text-danger"
        : tone === "muted"
          ? "text-muted"
          : "text-[#f2f4f7]";
  return (
    <div className="rounded-lg border border-line bg-panel2/60 px-2.5 py-2">
      <p className="text-[10px] tracking-wider text-muted uppercase">{label}</p>
      <p className={`mt-0.5 font-mono text-[15px] leading-tight ${toneClass}`}>{value}</p>
      {hint ? <p className="mt-0.5 text-[10px] text-muted/70">{hint}</p> : null}
    </div>
  );
}

/* ------------------------------ Rail marchés ------------------------------ */

export function MarketRail({
  markets,
  active,
  onSelect,
  loading,
}: {
  markets: MarketTicker[];
  active: string;
  onSelect: (symbol: string) => void;
  loading: boolean;
}) {
  return (
    <div className="rounded-xl border border-line bg-panel">
      <header className="border-b border-line px-3.5 py-2.5">
        <h2 className="text-[11px] font-semibold tracking-wider text-muted uppercase">Marchés</h2>
      </header>
      <ul>
        {markets.map((market) => {
          const selected = market.symbol === active;
          const up = market.change24hPct >= 0;
          return (
            <li key={market.symbol}>
              <button
                type="button"
                onClick={() => onSelect(market.symbol)}
                className={`flex w-full items-center justify-between border-l-2 px-3.5 py-2.5 text-left transition ${
                  selected
                    ? "border-mint bg-mint/5"
                    : "border-transparent hover:border-mint/40 hover:bg-white/[0.03]"
                }`}
              >
                <span>
                  <span
                    className={`block text-[12.5px] font-semibold ${selected ? "text-mint" : "text-[#f2f4f7]"}`}
                  >
                    {market.label}/USDT
                  </span>
                  <span className="text-[10.5px] text-muted">{market.name}</span>
                </span>
                <span className="text-right">
                  <span className="block font-mono text-[12px] text-[#f2f4f7]">{fmtPrice(market.price)}</span>
                  <span className={`font-mono text-[10.5px] ${up ? "text-mint" : "text-danger"}`}>
                    {fmtPct(market.change24hPct, 2)}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
        {markets.length === 0 && loading ? (
          <li className="px-3.5 py-3 text-[11.5px] text-muted">Chargement des marchés…</li>
        ) : null}
        {markets.length === 0 && !loading ? (
          <li className="px-3.5 py-3 text-[11.5px] text-muted">Flux indisponible.</li>
        ) : null}
      </ul>
      <div className="border-t border-line px-3.5 py-2 text-[10.5px] leading-relaxed text-muted/70">
        Index 1001x : prix consolidé multi-venues, mise à jour chaque seconde.
      </div>
    </div>
  );
}

/* ------------------------------- Prédiction ------------------------------ */

export function PredictionCard({ snapshot }: { snapshot: MarketSnapshot | null }) {
  if (!snapshot) {
    return (
      <Panel title="Moteur de prédiction">
        <p className="text-[12px] text-muted">Chargement du flux de marché…</p>
      </Panel>
    );
  }
  const { prediction, indicators, clusters } = snapshot;
  const up = prediction.direction === "HAUSSE";
  return (
    <Panel
      title="Prédiction 30 s"
      right={
        <span className="rounded border border-line px-1.5 py-0.5 text-[10px] text-muted">
          confiance {prediction.confidence.toFixed(1)} %
        </span>
      }
    >
      <div className="mb-3 flex items-center gap-3">
        <span
          className={`rounded-md px-3 py-1.5 text-[13px] font-bold ${
            up ? "bg-mint/15 text-mint" : "bg-danger/15 text-danger"
          }`}
        >
          {up ? "▲ HAUSSE" : "▼ BAISSE"}
        </span>
        <span className="font-mono text-[20px] text-[#f2f4f7]">{fmtPrice(prediction.target)}</span>
        <span className={`font-mono text-[12px] ${up ? "text-mint" : "text-danger"}`}>
          {fmtPct(prediction.targetChangePct, 3)}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <StatCard
          label="Cluster dominant"
          value={fmtPrice(clusters[0]?.centroid ?? 0)}
          hint={`${clusters[0]?.size ?? 0} points · ${clusters.length} clusters`}
        />
        <StatCard label="MA 7" value={fmtPrice(indicators.ma7)} hint={indicators.ma7 > snapshot.price ? "résistance" : "support"} />
        <StatCard
          label="Amplitude attendue"
          value={`${prediction.expectedMovePct.toFixed(3)} %`}
          hint="σ × √30 s"
        />
        <StatCard label="Score" value={prediction.score.toFixed(3)} tone={prediction.score >= 0 ? "mint" : "danger"} />
      </div>
    </Panel>
  );
}

export function GaugeCard({ snapshot }: { snapshot: MarketSnapshot | null }) {
  const momentum = snapshot?.indicators.momentum ?? 50;
  const rsi = snapshot?.indicators.rsi ?? 50;
  const score = Math.max(0, Math.min(100, momentum * 0.6 + rsi * 0.4));
  const angle = 180 - (score / 100) * 180;
  const rad = (angle * Math.PI) / 180;
  const cx = 110;
  const cy = 100;
  const r = 76;
  const nx = cx + Math.cos(rad) * r;
  const ny = cy - Math.sin(rad) * r;
  const label = score > 62 ? "ACHAT" : score < 38 ? "VENTE" : "NEUTRE";
  const tone = score > 62 ? "text-mint" : score < 38 ? "text-danger" : "text-muted";

  return (
    <Panel title="Jauge achat / vente">
      <svg viewBox="0 0 220 118" className="w-full max-w-[240px]">
        <defs>
          <linearGradient id="gauge-grad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#ff4d6d" />
            <stop offset="50%" stopColor="#3a404b" />
            <stop offset="100%" stopColor="#26fab0" />
          </linearGradient>
        </defs>
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="url(#gauge-grad)"
          strokeWidth="12"
          strokeLinecap="round"
        />
        {[0, 25, 50, 75, 100].map((tick) => {
          const a = ((180 - (tick / 100) * 180) * Math.PI) / 180;
          return (
            <line
              key={tick}
              x1={cx + Math.cos(a) * (r - 9)}
              y1={cy - Math.sin(a) * (r - 9)}
              x2={cx + Math.cos(a) * (r + 8)}
              y2={cy - Math.sin(a) * (r + 8)}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1.5"
            />
          );
        })}
        <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#f2f4f7" strokeWidth="3" strokeLinecap="round" />
        <circle cx={cx} cy={cy} r="5" fill="#f2f4f7" />
        <text x={cx - r + 4} y={cy + 16} fill="#ff4d6d" fontSize="10" textAnchor="middle">
          VENTE
        </text>
        <text x={cx} y={cy + 16} fill="#8a919e" fontSize="10" textAnchor="middle">
          NEUTRE
        </text>
        <text x={cx + r - 6} y={cy + 16} fill="#26fab0" fontSize="10" textAnchor="middle">
          ACHAT
        </text>
      </svg>
      <div className="mt-1 text-center">
        <p className={`text-[15px] font-semibold ${tone}`}>{label}</p>
        <p className="text-[10.5px] text-muted">
          score {score.toFixed(1)} · {snapshot?.prediction.direction ?? "—"} · confiance{" "}
          {(snapshot?.prediction.confidence ?? 0).toFixed(1)} %
        </p>
      </div>
    </Panel>
  );
}

/* --------------------------------- Tables -------------------------------- */

export function ValuesTable({ snapshot }: { snapshot: MarketSnapshot | null }) {
  const all = snapshot?.candles ?? [];
  const rows = all.slice(-8).reverse();
  return (
    <Panel title="Dernières valeurs" bodyClassName="p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[12px]">
          <thead className="text-[10px] tracking-wider text-muted uppercase">
            <tr>
              <th className="px-3.5 py-2">Heure</th>
              <th className="py-2 pr-3">Prix</th>
              <th className="py-2 pr-3">Var</th>
              <th className="py-2 pr-3">MA 7</th>
              <th className="py-3.5 pr-3.5">Volume</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {rows.map((candle) => {
              const change = ((candle.c - candle.o) / candle.o) * 100;
              const end = all.length - 8 + rows.indexOf(candle) + 1;
              const slice = all.slice(Math.max(0, end - 7), Math.max(1, end));
              const ma7 = slice.reduce((a, c) => a + c.c, 0) / Math.max(1, slice.length);
              return (
                <tr key={candle.t} className="border-t border-line">
                  <td className="px-3.5 py-2 text-muted">{fmtTime(candle.t)}</td>
                  <td className="py-2 pr-3 text-[#f2f4f7]">{fmtPrice(candle.c)}</td>
                  <td className={`py-2 pr-3 ${change >= 0 ? "text-mint" : "text-danger"}`}>
                    {fmtPct(change, 3)}
                  </td>
                  <td className="py-2 pr-3 text-muted">{fmtPrice(ma7)}</td>
                  <td className="py-3.5 pr-3.5 text-muted">{fmtCompact(candle.v)}</td>
                </tr>
              );
            })}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3.5 py-3 text-muted">
                  Aucune donnée
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export function IndicatorReadings({ snapshot }: { snapshot: MarketSnapshot | null }) {
  const reasons = snapshot?.prediction.reasons ?? [];
  return (
    <Panel title="Lectures des indicateurs" bodyClassName="p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[12px]">
          <thead className="text-[10px] tracking-wider text-muted uppercase">
            <tr>
              <th className="px-3.5 py-2">Indicateur</th>
              <th className="py-2 pr-3">Valeur</th>
              <th className="py-2 pr-3.5">Lecture</th>
            </tr>
          </thead>
          <tbody>
            {reasons.map((reason) => (
              <tr key={reason.name} className="border-t border-line">
                <td className="px-3.5 py-2 text-[#f2f4f7]">{reason.name}</td>
                <td className="py-2 pr-3 font-mono text-muted">{reason.value}</td>
                <td
                  className={`py-2 pr-3.5 ${
                    reason.tone === "up"
                      ? "text-mint"
                      : reason.tone === "down"
                        ? "text-danger"
                        : "text-muted"
                  }`}
                >
                  {reason.reading}
                </td>
              </tr>
            ))}
            {reasons.length === 0 ? (
              <tr>
                <td colSpan={3} className="px-3.5 py-3 text-muted">
                  Indicateurs en cours de calcul…
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export function EnginePanel({ engine }: { engine: EngineStats | null }) {
  const accuracy = engine?.accuracy ?? 0;
  const total = engine?.total ?? 0;
  return (
    <Panel
      title="Performance du moteur"
      right={<span className="text-[10.5px] text-muted">{total} signaux évalués</span>}
    >
      <div className="flex items-center justify-between text-[12px] text-muted">
        <span>Précision de la cible 30 s</span>
        <span className={`font-mono ${accuracy >= 50 ? "text-mint" : "text-danger"}`}>
          {accuracy.toFixed(1)} %
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-panel2">
        <div
          className="h-full rounded-full bg-mint transition-all"
          style={{ width: `${Math.max(2, accuracy)}%` }}
        />
      </div>
      <p className="mt-2 text-[10.5px] leading-relaxed text-muted/80">
        {engine?.hits ?? 0} cibles atteintes sur {total}. Chaque signal est confronté au prix spot
        30 secondes plus tard.
      </p>
    </Panel>
  );
}

export function SignalLog({ signals }: { signals: SignalRow[] }) {
  return (
    <Panel title="Journal des signaux" bodyClassName="p-0">
      <ul className="max-h-[210px] divide-y divide-line overflow-y-auto">
        {signals.map((signal) => (
          <li key={signal.id} className="flex items-center justify-between gap-2 px-3.5 py-2 text-[11.5px]">
            <span className="flex items-center gap-2">
              <span className={signal.direction === "HAUSSE" ? "text-mint" : "text-danger"}>
                {signal.direction === "HAUSSE" ? "▲" : "▼"}
              </span>
              <span className="font-mono text-[#f2f4f7]">{fmtPrice(signal.price)}</span>
              <span className="text-[10px] text-muted">{signal.confidence.toFixed(0)} %</span>
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] ${
                signal.hit === null || signal.hit === undefined
                  ? "border-line text-muted"
                  : signal.hit
                    ? "border-mint/50 text-mint"
                    : "border-danger/50 text-danger"
              }`}
            >
              {signal.hit === null || signal.hit === undefined
                ? "en cours"
                : signal.hit
                  ? "✓ cible"
                  : "✗ manquée"}
            </span>
            <span className="font-mono text-[10.5px] text-muted">
              {new Date(signal.createdAt).toLocaleTimeString("fr-FR", { hour12: false })}
            </span>
          </li>
        ))}
        {signals.length === 0 ? (
          <li className="px-3.5 py-3 text-[11.5px] text-muted">Aucun signal journalisé.</li>
        ) : null}
      </ul>
    </Panel>
  );
}

export function RulesCard() {
  const rows: [string, string][] = [
    ["Collatéral par position", "1 $ à 50 $"],
    ["Levier", "jusqu'à 1000×"],
    ["Taille", "collatéral × levier"],
    ["Gain maximum", "10 × collatéral"],
    ["Frais sur profit", "5 %"],
    ["Frais de liquidation", "2 % du collatéral"],
    ["Liquidation à", "0,098 % (1000×) · 0,196 % (500×)"],
    ["Frais d'ouverture / clôture", "0 $"],
    ["Funding", "0 $"],
    ["Positions par marché", "1"],
    ["Durée max", "24 heures"],
    ["Perte maximum", "le collatéral"],
  ];
  return (
    <Panel title="Règles du produit 1001x" bodyClassName="p-0">
      <dl className="divide-y divide-line text-[11.5px]">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between px-3.5 py-1.5">
            <dt className="text-muted">{label}</dt>
            <dd className="font-mono text-[#f2f4f7]">{value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
