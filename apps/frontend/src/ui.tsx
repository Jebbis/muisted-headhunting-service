// Small presentational helpers shared across pages.
import type { Metric } from "@wcl/shared";

// Official WoW class colors, keyed by the classSlug we store (from WCL `type`).
export const CLASS_COLORS: Record<string, string> = {
  DeathKnight: "#c41e3a",
  DemonHunter: "#a330c9",
  Druid: "#ff7c0a",
  Evoker: "#33937f",
  Hunter: "#aad372",
  Mage: "#3fc7eb",
  Monk: "#00ff98",
  Paladin: "#f48cba",
  Priest: "#ffffff",
  Rogue: "#fff468",
  Shaman: "#0070dd",
  Warlock: "#8788ee",
  Warrior: "#c69b6d",
};

// All classes in a stable display order (for the filter dropdown).
export const ALL_CLASSES = Object.keys(CLASS_COLORS).sort();

// Human label: insert a space in CamelCase class names ("DeathKnight" -> "Death Knight").
export function classLabel(slug: string | null | undefined): string {
  if (!slug) return "";
  return slug.replace(/([a-z])([A-Z])/g, "$1 $2");
}

export function classColor(slug: string | null | undefined): string {
  return (slug && CLASS_COLORS[slug]) || "var(--fg)";
}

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

// Death rate → red/yellow/green by fixed thresholds: >12.5% red, 7.5-12.5% yellow, <=7.5% green.
export function deathClass(rate: number | null | undefined): string {
  if (rate == null) return "d-none";
  if (rate > 12.5) return "d-hi"; // red
  if (rate > 7.5) return "d-mid"; // yellow
  return "d-lo"; // green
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

// A player name colored by their WoW class (the standard way to show class in WoW UIs).
export function PlayerName({
  name,
  classSlug,
}: {
  name: string;
  classSlug: string | null | undefined;
}) {
  return (
    <span className="pname" style={{ color: classColor(classSlug) }} title={classLabel(classSlug)}>
      {name}
    </span>
  );
}

// A small class label chip (used where a colored name isn't enough context).
export function ClassTag({ classSlug }: { classSlug: string | null | undefined }) {
  if (!classSlug) return null;
  return (
    <span className="badge" style={{ color: classColor(classSlug) }}>
      {classLabel(classSlug)}
    </span>
  );
}

export function metricLabel(m: Metric): string {
  return m === "hps" ? "HPS" : "DPS";
}

// --- skeleton loaders ---

// A shimmer bar. `w` is a CSS width (e.g. "70%", "40px").
export function Skel({ w = "60%" }: { w?: string }) {
  return <span className="sk" style={{ width: w }} />;
}

// Placeholder table rows matching a real table's column layout. `cols` describes each column:
// the shimmer width and whether it's a numeric (right-aligned) cell.
export function SkeletonRows({
  rows = 8,
  cols,
}: {
  rows?: number;
  cols: Array<{ w?: string; num?: boolean }>;
}) {
  return (
    <tbody>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r}>
          {cols.map((c, i) => (
            <td key={i} className={c.num ? "num" : undefined}>
              <Skel w={c.w ?? (c.num ? "40px" : "60%")} />
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

// Placeholder stat tiles (guild detail header).
export function SkeletonTiles({ count = 4 }: { count?: number }) {
  return (
    <div className="sk-tiles">
      {Array.from({ length: count }).map((_, i) => (
        <div className="tile" key={i}>
          <div className="k"><Skel w="50%" /></div>
          <div className="v"><span className="sk sk-tile" /></div>
        </div>
      ))}
    </div>
  );
}
