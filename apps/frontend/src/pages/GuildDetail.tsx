import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { DeathSettings } from "@wcl/shared";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { Parse, Death, DeathBar, RoleTag, deathClass, fmtPct, SkeletonRows, SkeletonTiles } from "../ui";

const DEFAULTS: DeathSettings = { cutoffAfterDeaths: 2, massDeathCount: 5, massDeathWindowMs: 3000 };

export function GuildDetail() {
  const { id } = useParams();
  const guildId = Number(id);

  const [tierId, setTierId] = useState<number | undefined>(undefined);
  const [encounterId, setEncounterId] = useState<number | undefined>(undefined);
  const [settings, setSettings] = useState<DeathSettings>(DEFAULTS);

  const { data, error, loading } = useAsync(
    () => api.guild(guildId, { tierId, encounterId, settings }),
    [guildId, tierId, encounterId, settings.cutoffAfterDeaths, settings.massDeathCount, settings.massDeathWindowMs],
  );

  const tiers = useAsync(() => api.tiers(), []);

  const set = (patch: Partial<DeathSettings>) => setSettings((s) => ({ ...s, ...patch }));

  return (
    <>
      <div className="breadcrumb">
        <Link to="/">Guilds</Link> / {data?.guild.name ?? "…"}
      </div>
      <div className="page-head">
        <h1 className="page-title">{data?.guild.name ?? "Guild"}</h1>
        <div className="page-sub">
          {data?.guild.serverSlug} · {data?.guild.region} · {data?.guild.faction}
        </div>
      </div>

      {/* tier + boss switchers */}
      <div className="controls">
        <div className="select">
          <select
            value={tierId ?? (data?.tier?.id ?? "")}
            onChange={(e) => {
              setTierId(Number(e.target.value));
              setEncounterId(undefined);
            }}
          >
            {(tiers.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>

        <div className="seg">
          <button className={encounterId == null ? "active" : ""} onClick={() => setEncounterId(undefined)}>
            Tier overall
          </button>
        </div>
        <div className="select">
          <select value={encounterId ?? ""} onChange={(e) => setEncounterId(e.target.value ? Number(e.target.value) : undefined)}>
            <option value="">By boss…</option>
            {(data?.tier?.encounters ?? []).map((enc) => (
              <option key={enc.wclId} value={enc.wclId}>{enc.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* death-setting controls (compute-on-read: instant re-score) */}
      <div className="settings-bar">
        <div className="setting">
          <label>Count first</label>
          <input type="range" min={1} max={5} value={settings.cutoffAfterDeaths}
            onChange={(e) => set({ cutoffAfterDeaths: Number(e.target.value) })} />
          <span className="val">{settings.cutoffAfterDeaths}</span>
          <span style={{ color: "var(--muted)" }}>deaths/pull</span>
        </div>
        <div className="setting">
          <label>Mass-death ≥</label>
          <input type="range" min={2} max={10} value={settings.massDeathCount}
            onChange={(e) => set({ massDeathCount: Number(e.target.value) })} />
          <span className="val">{settings.massDeathCount}</span>
          <span style={{ color: "var(--muted)" }}>in {(settings.massDeathWindowMs / 1000).toFixed(0)}s excludes pull</span>
        </div>
      </div>

      {/* summary tiles */}
      {loading ? (
        <SkeletonTiles count={4} />
      ) : data && data.tier ? (
        <div className="stat-tiles">
          <div className="tile"><div className="k">Avg death %</div><div className="v">
            <span className={deathClass(data.avgDeathRate)}>{fmtPct(data.avgDeathRate, 1)}</span>
          </div></div>
          <div className="tile"><div className="k">Progress pulls</div><div className="v">{data.totalPulls}</div></div>
          <div className="tile"><div className="k">Excluded (wipes)</div><div className="v">{data.excludedPulls}</div></div>
          <div className="tile"><div className="k">Raiders</div><div className="v">{data.players.length}</div></div>
        </div>
      ) : null}

      <div className="card">
        <div className="card-head"><span>Players</span><span style={{ textTransform: "none", color: "var(--muted)" }}>sorted by death rate</span></div>
        <table>
          <thead>
            <tr>
              <th>Player</th>
              <th></th>
              <th className="num">Death %</th>
              <th className="num">Deaths</th>
              <th className="num">Died 1st</th>
              <th className="num">Pulls</th>
              <th className="num">{encounterId != null ? "Parse" : "Parse avg"}</th>
            </tr>
          </thead>
          {loading ? (
            <SkeletonRows rows={10} cols={[{ w: "45%" }, { w: "36px" }, { num: true }, { num: true }, { num: true }, { num: true }, { num: true }]} />
          ) : (
            <tbody>
              {(data?.players ?? []).map((row) => (
                <tr key={row.player.id} className="row-link">
                  <td><Link to={`/players/${row.player.id}`} className="pname">{row.player.name}</Link></td>
                  <td><RoleTag role={row.player.role} /></td>
                  <td className="num">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, justifyContent: "flex-end" }}>
                      <DeathBar rate={row.death.deathRate} />
                      <Death rate={row.death.deathRate} />
                    </span>
                  </td>
                  <td className="num" style={{ color: "var(--secondary)" }}>{row.death.countedDeaths}</td>
                  <td className="num" style={{ color: "var(--muted)" }}>{row.death.diedFirst}</td>
                  <td className="num" style={{ color: "var(--muted)" }}>{row.death.pullsPresent}</td>
                  <td className="num"><Parse value={row.parseAvg} digits={0} /></td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
        {!loading && error && <div className="empty">Failed: {error}</div>}
        {!loading && data && data.players.length === 0 && !error && (
          <div className="empty">No data for this scope yet.</div>
        )}
      </div>
    </>
  );
}
