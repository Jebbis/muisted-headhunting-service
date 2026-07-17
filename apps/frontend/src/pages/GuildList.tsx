import { Link } from "react-router-dom";
import { api } from "../api";
import { useAsync } from "../useAsync";

export function GuildList() {
  const { data, error, loading } = useAsync(() => api.guilds(), []);

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Guilds</h1>
        <div className="page-sub">Tracked guilds — progress-pull death metrics and parse rankings.</div>
      </div>

      <div className="card">
        <div className="card-head">
          <span>Tracked</span>
          <span style={{ textTransform: "none", color: "var(--muted)" }}>
            {data ? `${data.length} guild${data.length === 1 ? "" : "s"}` : ""}
          </span>
        </div>
        {loading && <div className="loading">Loading…</div>}
        {error && <div className="empty">Failed to load: {error}</div>}
        {data && data.length === 0 && <div className="empty">No guilds tracked yet.</div>}
        {data && data.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>Guild</th>
                <th>Realm</th>
                <th>Region</th>
                <th>Faction</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.map((g) => (
                <tr key={g.id} className="row-link">
                  <td>
                    <Link to={`/guilds/${g.id}`} className="pname">{g.name}</Link>
                  </td>
                  <td style={{ color: "var(--secondary)", textTransform: "capitalize" }}>{g.serverSlug}</td>
                  <td style={{ color: "var(--secondary)" }}>{g.region}</td>
                  <td style={{ color: "var(--secondary)" }}>{g.faction ?? "—"}</td>
                  <td>
                    <span className="badge">{g.trackingStatus}</span>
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
