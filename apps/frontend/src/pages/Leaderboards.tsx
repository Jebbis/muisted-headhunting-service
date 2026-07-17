import { useState } from "react";
import { Link } from "react-router-dom";
import type { LeaderboardMetric } from "@wcl/shared";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { Parse, Death } from "../ui";

export function Leaderboards() {
  const [metric, setMetric] = useState<LeaderboardMetric>("parses");
  const [tierId, setTierId] = useState<number | undefined>(undefined);

  const tiers = useAsync(() => api.tiers(), []);
  const { data, error, loading } = useAsync(
    () => api.leaderboard(metric, { tierId, limit: 50 }),
    [metric, tierId],
  );

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Leaderboards</h1>
        <div className="page-sub">Top players across all tracked guilds — each stat shows the guild it was earned with.</div>
      </div>

      <div className="controls">
        <div className="seg">
          <button className={metric === "parses" ? "active" : ""} onClick={() => setMetric("parses")}>Best parses</button>
          <button className={metric === "deaths" ? "active" : ""} onClick={() => setMetric("deaths")}>Most deaths</button>
        </div>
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
          <span>{metric === "parses" ? "Highest parse average" : "Highest death rate"}</span>
          <span style={{ textTransform: "none", color: "var(--muted)" }}>{data?.tier.name}</span>
        </div>
        {loading && <div className="loading">Loading…</div>}
        {error && <div className="empty">Failed: {error}</div>}
        {data && data.entries.length === 0 && <div className="empty">No data.</div>}
        {data && data.entries.length > 0 && (
          <table>
            <thead>
              <tr>
                <th className="num">#</th>
                <th>Player</th>
                <th>Guild</th>
                {metric === "deaths" && <th className="num">Pulls</th>}
                <th className="num">{metric === "parses" ? "Parse avg" : "Death %"}</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((e) => (
                <tr key={`${e.player.id}-${e.guild.id}`} className="row-link">
                  <td className="num rank">{e.rank}</td>
                  <td><Link to={`/players/${e.player.id}`} className="pname">{e.player.name}</Link></td>
                  <td style={{ color: "var(--secondary)" }}>
                    <Link to={`/guilds/${e.guild.id}`}>{e.guild.name}</Link>
                  </td>
                  {metric === "deaths" && <td className="num" style={{ color: "var(--muted)" }}>{e.detail?.pullsPresent ?? ""}</td>}
                  <td className="num">
                    {metric === "parses" ? <Parse value={e.value} digits={1} /> : <Death rate={e.value} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
