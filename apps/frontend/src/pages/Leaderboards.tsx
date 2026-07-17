import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { Parse, Death } from "../ui";

type SortKey = "parse" | "death";

export function Leaderboards() {
  const [tierId, setTierId] = useState<number | undefined>(undefined);
  const [sort, setSort] = useState<SortKey>("parse");

  const tiers = useAsync(() => api.tiers(), []);
  const { data, error, loading } = useAsync(() => api.leaderboard({ tierId }), [tierId]);

  const sorted = useMemo(() => {
    const rows = data?.entries ?? [];
    const copy = [...rows];
    if (sort === "parse") {
      copy.sort((a, b) => (b.parseAvg ?? -1) - (a.parseAvg ?? -1));
    } else {
      // least deaths first; null death rates (below pull threshold) sink to the bottom
      copy.sort((a, b) => {
        const ar = a.death.deathRate, br = b.death.deathRate;
        if (ar == null && br == null) return 0;
        if (ar == null) return 1;
        if (br == null) return -1;
        return ar - br;
      });
    }
    return copy;
  }, [data, sort]);

  const th = (key: SortKey, label: string) => (
    <th
      className="num sortable"
      aria-sort={sort === key ? "descending" : "none"}
      onClick={() => setSort(key)}
    >
      {label} {sort === key ? "▾" : ""}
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
        <div className="seg">
          <button className={sort === "parse" ? "active" : ""} onClick={() => setSort("parse")}>Best parses</button>
          <button className={sort === "death" ? "active" : ""} onClick={() => setSort("death")}>Least deaths</button>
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
