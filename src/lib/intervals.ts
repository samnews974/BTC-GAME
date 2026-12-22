export type IntervalKey = "1s" | "5s" | "15s" | "1m" | "5m";

export const INTERVALS: { key: IntervalKey; label: string; seconds: number }[] = [
  { key: "1s", label: "1 s", seconds: 1 },
  { key: "5s", label: "5 s", seconds: 5 },
  { key: "15s", label: "15 s", seconds: 15 },
  { key: "1m", label: "1 min", seconds: 60 },
  { key: "5m", label: "5 min", seconds: 300 },
];

export function isIntervalKey(value: string | null | undefined): value is IntervalKey {
  return value === "1s" || value === "5s" || value === "15s" || value === "1m" || value === "5m";
}
