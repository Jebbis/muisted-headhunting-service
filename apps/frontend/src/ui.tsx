// Small presentational helpers shared across pages.
import type { Metric } from "@wcl/shared";

// Parse percentile → color class (Warcraft Logs bracket colors, per project spec).
export function parseClass(p: number | null | undefined): string {
  if (p == null) return "p-none";
  if (p >= 100) return "p-100"; // #e5cc80
  if (p >= 99) return "p-99"; // #e268a8
  if (p >= 95) return "p-95"; // #ff8000
  if (p >= 75) return "p-75"; // #a335ee
  if (p >= 50) return "p-50"; // #0070ff
  if (p >= 25) return "p-25"; // #1eff00
  return "p-0"; // #666
}

export function fmtPct(p: number | null | undefined, digits = 0): string {
  if (p == null) return "—";
  return `${p.toFixed(digits)}%`;
}

// Parse % is FLOORED, never rounded up: 99.7% must read "99%", not "100%". Only a true 100
// shows 100 (its own bracket/color). At 1 decimal we floor to that decimal.
export function fmtParse(p: number | null | undefined, digits = 0): string {
  if (p == null) return "—";
  const factor = 10 ** digits;
  const floored = Math.floor(p * factor) / factor;
  return `${floored.toFixed(digits)}%`;
}

// Death rate → severity class (higher is worse).
export function deathClass(rate: number | null | undefined): string {
  if (rate == null) return "d-lo";
  if (rate >= 15) return "d-hi";
  if (rate >= 8) return "d-mid";
  return "d-lo";
}

export function Parse({ value, digits = 0 }: { value: number | null | undefined; digits?: number }) {
  return <span className={parseClass(value)}>{fmtParse(value, digits)}</span>;
}

export function Death({ rate, digits = 1 }: { rate: number | null | undefined; digits?: number }) {
  return <span className={deathClass(rate)}>{fmtPct(rate, digits)}</span>;
}

// Death-rate mini bar (visual weight next to the number).
export function DeathBar({ rate, max = 25 }: { rate: number | null | undefined; max?: number }) {
  const w = rate == null ? 0 : Math.min(60, (rate / max) * 60);
  return <span className="bar" style={{ width: `${w}px` }} />;
}

export function RoleTag({ role }: { role: string | null }) {
  if (!role) return null;
  return <span className="badge" style={{ textTransform: "capitalize" }}>{role}</span>;
}

export function metricLabel(m: Metric): string {
  return m === "hps" ? "HPS" : "DPS";
}
