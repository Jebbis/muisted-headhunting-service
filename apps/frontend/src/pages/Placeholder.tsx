import { useEffect, useState } from "react";
import type { HealthResponse } from "@wcl/shared";

// M1 placeholder. Pings the backend so verifying the scaffold also proves the
// frontend → backend wiring (Vite proxy → Fastify) works end to end.
export function Placeholder(): React.JSX.Element {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<HealthResponse>;
      })
      .then(setHealth)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  return (
    <main>
      <h1>Warcraft Logs Guild Dashboard</h1>
      <p>Scaffold is running (Milestone 1).</p>
      <h2>Backend health</h2>
      {health && (
        <pre style={{ background: "#f4f4f4", padding: "0.75rem" }}>
          {JSON.stringify(health, null, 2)}
        </pre>
      )}
      {error && (
        <p style={{ color: "crimson" }}>
          Could not reach backend: {error} (is the backend running on :3001?)
        </p>
      )}
      {!health && !error && <p>Checking backend…</p>}
    </main>
  );
}
