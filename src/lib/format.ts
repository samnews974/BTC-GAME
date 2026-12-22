export function fmtUsd(value: number, digits = 2): string {
  return new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function fmtSignedUsd(value: number, digits = 2): string {
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  // Sur les petits gains (levier sur bougies 1 s), on affiche plus de décimales.
  const effective = Math.abs(value) < 0.01 && value !== 0 ? 4 : digits;
  return `${sign}${fmtUsd(Math.abs(value), effective)}`;
}

/** Prix adaptés à la décimale du marché (BTC → 2, ADA → 5). */
export function fmtPrice(value: number): string {
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 2 : abs >= 1 ? 4 : 5;
  return new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function fmtPct(value: number, digits = 2): string {
  return `${value > 0 ? "+" : ""}${fmtUsd(value, digits)} %`;
}

export function fmtCompact(value: number): string {
  return new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 2 }).format(value);
}

export function fmtTime(ms: number): string {
  return new Date(ms).toLocaleTimeString("fr-FR", { hour12: false });
}

export function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("fr-FR", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function fmtClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function shortAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}
