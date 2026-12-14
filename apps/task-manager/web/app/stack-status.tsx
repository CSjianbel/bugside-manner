"use client";

import { useEffect, useState } from "react";

type Ready = { status: string; checks: Record<string, string> };

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

/** Shows the gateway's /ready result. Also proves the browser can reach the gateway (CORS). */
export function StackStatus() {
  const [ready, setReady] = useState<Ready | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API_URL}/ready`, { credentials: "include" })
      .then((res) => res.json() as Promise<Ready>)
      .then(setReady)
      .catch((err: unknown) => setError(String(err)));
  }, []);

  if (error) return <p>Gateway unreachable: {error}</p>;
  if (!ready) return <p>Checking services…</p>;

  return (
    <section>
      <h2>Stack: {ready.status}</h2>
      <ul>
        {Object.entries(ready.checks).map(([name, result]) => (
          <li key={name}>
            {name}: {result}
          </li>
        ))}
      </ul>
    </section>
  );
}
