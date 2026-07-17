import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAsync } from "../useAsync";

export function GuildList() {
  const [reloadKey, setReloadKey] = useState(0);
  const { data, error, loading } = useAsync(() => api.guilds(), [reloadKey]);

  // add-guild form state
  const [name, setName] = useState("");
  const [realm, setRealm] = useState("");
  const [region, setRegion] = useState("EU");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !realm.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.addGuild({ name: name.trim(), realm: realm.trim(), region });
      setMsg({ ok: true, text: `${r.created ? "Added" : "Already tracked"}: ${r.name}` });
      setName("");
      setRealm("");
      setReloadKey((k) => k + 1);
    } catch (err) {
      setMsg({ ok: false, text: String(err instanceof Error ? err.message : err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Guilds</h1>
        <div className="page-sub">Tracked guilds — progress-pull death metrics and parse rankings.</div>
      </div>

      {/* add guild */}
      <form className="add-guild" onSubmit={submit}>
        <input className="inp" placeholder="Guild name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="inp" placeholder="Realm (e.g. Stormreaver)" value={realm} onChange={(e) => setRealm(e.target.value)} />
        <div className="select">
          <select value={region} onChange={(e) => setRegion(e.target.value)}>
            <option value="EU">EU</option>
            <option value="US">US</option>
            <option value="KR">KR</option>
            <option value="TW">TW</option>
          </select>
        </div>
        <button className="btn" disabled={busy || !name.trim() || !realm.trim()}>
          {busy ? "Resolving…" : "Add guild"}
        </button>
        {msg && (
          <span className="add-msg" style={{ color: msg.ok ? "var(--good)" : "var(--bad)" }}>
            {msg.text}
          </span>
        )}
      </form>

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
                <th className="num">World</th>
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
                  <td className="num">{g.worldRank != null ? <span className="wrank">#{g.worldRank}</span> : <span style={{ color: "var(--faint)" }}>—</span>}</td>
                  <td><Link to={`/guilds/${g.id}`} className="pname">{g.name}</Link></td>
                  <td style={{ color: "var(--secondary)", textTransform: "capitalize" }}>{g.serverSlug.replace(/-/g, " ")}</td>
                  <td style={{ color: "var(--secondary)" }}>{g.region}</td>
                  <td style={{ color: "var(--secondary)" }}>{g.faction ?? "—"}</td>
                  <td><span className="badge">{g.trackingStatus}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
