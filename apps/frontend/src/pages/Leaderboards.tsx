import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { Parse, Death } from "../ui";

type SortKey = "parse" | "death";
type SortDir = "asc" | "desc";

export function Leaderboards() {
  const [tierId, setTierId] = useState<number | undefined>(undefined);
  const [sort, setSort] = useState<SortKey>("parse");
  // Default direction per column: parses high→low, deaths low→high (least deaths first).
  const [dir, setDir] = useState<SortDir>("desc");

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
    const copy = [...rows];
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
  }, [data, sort, dir]);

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
      </div>

      <div className="card">
        <div className="card-head">
          <span>Players</span>
          <span style={{ textTransform: "none", color: "var(--muted)" }}>{data?.tier.name}</span>
        </div>
        {loading && <div className="loading">Loading…</div>}
        {error && <div className="empty">Failed: {error}</div>}
        {data && sorted.length === 0 && <div className="empty">No data.</div>}
        {data && sorted.length > 0 && (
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
            <tbody>
              {sorted.map((e, i) => (
                <tr key={`${e.player.id}-${e.guild.id}`} className="row-link">
                  <td className="num rank">{i + 1}</td>
                  <td><Link to={`/players/${e.player.id}`} className="pname">{e.player.name}</Link></td>
                  <td style={{ color: "var(--secondary)" }}>
                    <Link to={`/guilds/${e.guild.id}`}>{e.guild.name}</Link>
                  </td>
                  <td className="num"><Parse value={e.parseAvg} digits={1} /></td>
                  <td className="num"><Death rate={e.death.deathRate} /></td>
                  <td className="num" style={{ color: "var(--muted)" }}>{e.death.pullsPresent}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
