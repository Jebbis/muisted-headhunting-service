import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { Parse, Death, RoleTag, metricLabel, SkeletonRows, classColor, classLabel } from "../ui";

export function PlayerDetail() {
  const { id } = useParams();
  const playerId = Number(id);
  const { data, error, loading } = useAsync(() => api.player(playerId), [playerId]);

  return (
    <>
      <div className="breadcrumb">
        <Link to="/">Guilds</Link> / Player
      </div>
      <div className="page-head">
        <h1 className="page-title" style={{ display: "flex", alignItems: "center", gap: 10, color: classColor(data?.player.classSlug) }}>
          {data?.player.name ?? "Player"}
          {data && <RoleTag role={data.player.role} />}
        </h1>
        <div className="page-sub">
          {classLabel(data?.player.classSlug)}{data?.player.server ? ` · ${data.player.server}` : ""}
        </div>
      </div>

      {loading && (
        <div className="card">
          <div className="card-head"><span><span className="sk" style={{ width: "120px" }} /></span></div>
          <table>
            <thead>
              <tr>
                <th>Boss</th><th className="num">Parse</th><th></th>
                <th className="num">Death %</th><th className="num">Deaths</th>
                <th className="num">Died 1st</th><th className="num">Pulls</th>
              </tr>
            </thead>
            <SkeletonRows rows={8} cols={[{ w: "55%" }, { num: true }, { w: "60px" }, { num: true }, { num: true }, { num: true }, { num: true }]} />
          </table>
        </div>
      )}
      {!loading && error && <div className="empty">Failed: {error}</div>}
      {!loading && data && data.tiers.length === 0 && <div className="empty">No tracked tier data for this player.</div>}

      {!loading && data?.tiers.map((t) => (
        <div className="card" key={t.tier.id}>
          <div className="card-head">
            <span>{t.tier.name}</span>
            <span style={{ textTransform: "none", color: "var(--muted)" }}>
              {t.guild?.name} · parse avg <Parse value={t.parseAvg} /> · death <Death rate={t.deathOverall.deathRate} />
            </span>
          </div>
          <table>
            <thead>
              <tr>
                <th>Boss</th>
                <th className="num">Parse</th>
                <th></th>
                <th className="num">Death %</th>
                <th className="num">Deaths</th>
                <th className="num">Died 1st</th>
                <th className="num">Pulls</th>
              </tr>
            </thead>
            <tbody>
              {t.bosses.map((b) => (
                <tr key={b.encounterId}>
                  <td className="pname" style={{ cursor: "default" }}>{b.encounterName}</td>
                  <td className="num"><Parse value={b.parse?.bestPercent} digits={0} /></td>
                  <td style={{ color: "var(--faint)", fontSize: 11 }}>
                    {b.parse ? `${metricLabel(b.parse.metric)} · ${b.parse.specName ?? ""}` : ""}
                  </td>
                  <td className="num"><Death rate={b.death.deathRate} /></td>
                  <td className="num" style={{ color: "var(--secondary)" }}>{b.death.countedDeaths}</td>
                  <td className="num" style={{ color: "var(--muted)" }}>{b.death.diedFirst}</td>
                  <td className="num" style={{ color: "var(--muted)" }}>{b.death.pullsPresent}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </>
  );
}
