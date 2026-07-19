import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { Parse, Death, SkeletonRows, PlayerName, ALL_CLASSES, classLabel } from "../ui";

type SortKey = "parse" | "death";
type SortDir = "asc" | "desc";

export function Leaderboards() {
  const [tierId, setTierId] = useState<number | undefined>(undefined);
  const [sort, setSort] = useState<SortKey>("parse");
  // Default direction per column: parses high→low, deaths low→high (least deaths first).
  const [dir, setDir] = useState<SortDir>("desc");
  // Max death-rate filter (client-side): hide players above this % death ratio. 50 = show all.
  const MAX_DEATH = 50;
  const [maxDeath, setMaxDeath] = useState(MAX_DEATH);
  // Min pulls filter (client-side): hide players with fewer pulls present in the tier.
  const [minPulls, setMinPulls] = useState(0);
  // Class filter: "" = all classes, else a classSlug.
  const [classFilter, setClassFilter] = useState("");

  const tiers = useAsync(() => api.tiers(), []);
  const { data, error, loading } = useAsync(() => api.leaderboard({ tierId }), [tierId]);

  // Click a column: if it's the active one, flip direction; otherwise switch to it with its
  // natural default (parse desc = best first, death asc = least first).
  const clickSort = (key: SortKey) => {
    if (key === sort) {
      setDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSort(key);
      setDir(key === "parse" ? "desc" : "asc");
    }
  };

  const sorted = useMemo(() => {
    const rows = data?.entries ?? [];
    // Filters: class, max death-rate (keep <= maxDeath; nulls excluded once below max), min pulls.
    const filtered = rows.filter((e) => {
      if (classFilter && e.player.classSlug !== classFilter) return false;
      if (minPulls > 0 && e.death.pullsPresent < minPulls) return false;
      if (maxDeath < MAX_DEATH && (e.death.deathRate == null || e.death.deathRate > maxDeath))
        return false;
      return true;
    });
    const copy = [...filtered];
    const val = (e: (typeof rows)[number]) =>
      sort === "parse" ? e.parseAvg : e.death.deathRate;
    copy.sort((a, b) => {
      const av = val(a), bv = val(b);
      // nulls always sink to the bottom regardless of direction
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      return dir === "asc" ? av - bv : bv - av;
    });
    return copy;
  }, [data, sort, dir, maxDeath, minPulls, classFilter]);

  const th = (key: SortKey, label: string) => (
    <th
      className="num sortable"
      aria-sort={sort === key ? (dir === "asc" ? "ascending" : "descending") : "none"}
      onClick={() => clickSort(key)}
    >
      {label} {sort === key ? (dir === "asc" ? "▴" : "▾") : ""}
    </th>
  );

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Leaderboards</h1>
        <div className="page-sub">
          Every tracked player — parse average and progress-death rate side by side. Click a
          column to sort. Each stat shows the guild it was earned with.
        </div>
      </div>

      <div className="controls">
        <div className="select">
          <select value={tierId ?? (data?.tier.id ?? "")} onChange={(e) => setTierId(Number(e.target.value))}>
            {(tiers.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>
        <div className="select">
          <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
            <option value="">All classes</option>
            {ALL_CLASSES.map((c) => (
              <option key={c} value={c}>{classLabel(c)}</option>
            ))}
          </select>
        </div>
        <div className="setting setting-block">
          <label>Max death %</label>
          <input type="range" min={0} max={MAX_DEATH} step={0.5} value={maxDeath}
            onChange={(e) => setMaxDeath(Number(e.target.value))} />
          <span className="val">{maxDeath}%</span>
        </div>
        <div className="setting setting-block">
          <label>Min pulls</label>
          <input type="range" min={0} max={200} step={5} value={minPulls}
            onChange={(e) => setMinPulls(Number(e.target.value))} />
          <span className="val">{minPulls}</span>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <span>Players{maxDeath < MAX_DEATH || minPulls > 0 ? ` · ${sorted.length} shown` : ""}</span>
          <span style={{ textTransform: "none", color: "var(--muted)" }}>{data?.tier.name}</span>
        </div>
        <table>
          <thead>
            <tr>
              <th className="num">#</th>
              <th>Player</th>
              <th>Guild</th>
              {th("parse", "Parse avg")}
              {th("death", "Death %")}
              <th className="num">Pulls</th>
            </tr>
          </thead>
          {loading ? (
            <SkeletonRows rows={12} cols={[{ num: true, w: "20px" }, { w: "50%" }, { w: "45%" }, { num: true }, { num: true }, { num: true }]} />
          ) : (
            <tbody>
              {sorted.map((e, i) => (
                <tr key={`${e.player.id}-${e.guild.id}`} className="row-link">
                  <td className="num rank">{i + 1}</td>
                  <td><Link to={`/players/${e.player.id}`}><PlayerName name={e.player.name} classSlug={e.player.classSlug} /></Link></td>
                  <td style={{ color: "var(--secondary)" }}>
                    <Link to={`/guilds/${e.guild.id}`}>{e.guild.name}</Link>
                  </td>
                  <td className="num"><Parse value={e.parseAvg} digits={1} /></td>
                  <td className="num"><Death rate={e.death.deathRate} /></td>
                  <td className="num" style={{ color: "var(--muted)" }}>{e.death.pullsPresent}</td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
        {!loading && error && <div className="empty">Failed: {error}</div>}
        {!loading && data && sorted.length === 0 && !error && <div className="empty">No data.</div>}
      </div>
    </>
  );
}
