import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { GATEWAY_URL, readLogs, sleep, WEB_URL } from "./helpers.js";

describe("running stack", () => {
  it("gateway /ready reports every service ready", async () => {
    const res = await fetch(`${GATEWAY_URL}/ready`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "ready",
      checks: { users: "ok", tasks: "ok", notify: "ok" },
    });
  });

  it("one request ID shows up in the logs of every service it touched", async () => {
    const requestId = `e2e-${randomUUID()}`;
    const res = await fetch(`${GATEWAY_URL}/ready`, { headers: { "x-request-id": requestId } });
    expect(res.headers.get("x-request-id")).toBe(requestId);

    const services = ["gateway", "users", "tasks", "notify"];
    let seen = new Set<string>();
    // Docker may take a moment to flush logs.
    for (let attempt = 0; attempt < 10 && seen.size < services.length; attempt++) {
      const lines = await readLogs(services, "2m");
      seen = new Set(lines.filter((l) => l.requestId === requestId).map((l) => String(l.service)));
      if (seen.size < services.length) await sleep(500);
    }
    expect([...seen].sort()).toEqual([...services].sort());
  });

  it("web app serves the placeholder page", async () => {
    const res = await fetch(WEB_URL);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Task Manager");
  });

  it("gateway allows the web origin with credentials", async () => {
    const res = await fetch(`${GATEWAY_URL}/ready`, { headers: { origin: WEB_URL } });
    expect(res.headers.get("access-control-allow-origin")).toBe(WEB_URL);
    expect(res.headers.get("access-control-allow-credentials")).toBe("true");
  });
});
