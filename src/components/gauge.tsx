"use client";

type Props = {
  momentum: number;
  rsi: number;
  direction: "HAUSSE" | "BAISSE";
  confidence: number;
};

export default function Gauge({ momentum, rsi, direction, confidence }: Props) {
  const raw = momentum * 0.6 + rsi * 0.4;
  const score = Math.max(0, Math.min(100, raw));
  const angle = 180 - (score / 100) * 180;
  const rad = (angle * Math.PI) / 180;
  const cx = 110;
  const cy = 104;
  const r = 78;
  const nx = cx + Math.cos(rad) * r;
  const ny = cy - Math.sin(rad) * r;

  const label = score > 62 ? "ACHAT" : score < 38 ? "VENTE" : "NEUTRE";
  const tone = score > 62 ? "text-emerald-400" : score < 38 ? "text-rose-400" : "text-white/60";

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 220 120" className="w-full max-w-[260px]">
        <defs>
          <linearGradient id="gauge-grad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#ff5c6c" />
            <stop offset="50%" stopColor="#8a8a8a" />
            <stop offset="100%" stopColor="#22d38a" />
          </linearGradient>
        </defs>
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="url(#gauge-grad)"
          strokeWidth="14"
          strokeLinecap="round"
          opacity="0.85"
        />
        {[0, 25, 50, 75, 100].map((tick) => {
          const a = ((180 - (tick / 100) * 180) * Math.PI) / 180;
          const x1 = cx + Math.cos(a) * (r - 10);
          const y1 = cy - Math.sin(a) * (r - 10);
          const x2 = cx + Math.cos(a) * (r + 9);
          const y2 = cy - Math.sin(a) * (r + 9);
          return (
            <line key={tick} x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(255,255,255,0.25)" strokeWidth="1.5" />
          );
        })}
        <line
          x1={cx}
          y1={cy}
          x2={nx}
          y2={ny}
          stroke="#f5c34b"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r="6" fill="#f5c34b" />
        <text x={cx - r + 2} y={cy + 16} fill="#ff8a95" fontSize="10" textAnchor="middle">
          VENTE
        </text>
        <text x={cx} y={cy + 16} fill="rgba(255,255,255,0.45)" fontSize="10" textAnchor="middle">
          NEUTRE
        </text>
        <text x={cx + r - 6} y={cy + 16} fill="#5ce0a8" fontSize="10" textAnchor="middle">
          ACHAT
        </text>
      </svg>
      <div className="mt-1 text-center">
        <p className={`text-lg font-semibold tracking-wide ${tone}`}>{label}</p>
        <p className="text-[11px] text-white/45">
          Score {score.toFixed(1)} · biais {direction} · confiance {confidence.toFixed(1)} %
        </p>
      </div>
    </div>
  );
}
