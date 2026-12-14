import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createLogger, createServiceClient, getContext } from "@task-manager/shared";
import { createApp, type Upstreams } from "../src/app.js";

const log = createLogger("gateway");
const WEB = "http://localhost:3000";
const AUTH = { jwtSecret: "test-only-jwt-secret-not-used-anywhere-else", secureCookies: false };

/** Fake services: `down` lists the ones that fail /ready. Records the headers they get. */
function fakeUpstreams(down: string[] = []) {
  const calls: { service: string; headers: Record<string, string> }[] = [];
  const make = (service: string) =>
    createServiceClient({
      service,
      baseUrl: `http://${service}:8080`,
      fetch: vi.fn(async (_url: URL, init: RequestInit) => {
        calls.push({ service, headers: init.headers as Record<string, string> });
        return new Response("{}", { status: down.includes(service) ? 503 : 200 });
      }) as unknown as typeof fetch,
    });
  const upstreams: Upstreams = {
    users: make("users"),
    tasks: make("tasks"),
    notify: make("notify"),
  };
  return { upstreams, calls };
}

describe("gateway skeleton", () => {
  it("/ready is 200 when every service is ready", async () => {
    const { upstreams } = fakeUpstreams();
    const res = await request(createApp({ log, upstreams, webOrigin: WEB, ...AUTH })).get("/ready");
    expect(res.status).toBe(200);
    expect(res.body.checks).toEqual({ users: "ok", tasks: "ok", notify: "ok" });
  });

  it("/ready is 503 and names the service that is down", async () => {
    const { upstreams } = fakeUpstreams(["tasks"]);
    const res = await request(createApp({ log, upstreams, webOrigin: WEB, ...AUTH })).get("/ready");
    expect(res.status).toBe(503);
    expect(res.body.checks.tasks).toBe("fail");
  });

  it("passes its request ID to every service", async () => {
    const { upstreams, calls } = fakeUpstreams();
    const res = await request(createApp({ log, upstreams, webOrigin: WEB, ...AUTH })).get("/ready");
    const id = res.headers["x-request-id"];
    expect(calls).toHaveLength(3);
    for (const call of calls) expect(call.headers["x-request-id"]).toBe(id);
  });

  it("ignores an x-user-id header sent by the browser", async () => {
    const { upstreams, calls } = fakeUpstreams();
    await request(createApp({ log, upstreams, webOrigin: WEB, ...AUTH }))
      .get("/ready")
      .set("x-user-id", "someone-else");
    for (const call of calls) expect(call.headers["x-user-id"]).toBeUndefined();
    expect(getContext()).toBeUndefined();
  });

  it("allows CORS with credentials only for the web origin", async () => {
    const { upstreams } = fakeUpstreams();
    const app = createApp({ log, upstreams, webOrigin: WEB, ...AUTH });
    const ok = await request(app).options("/api/tasks").set("origin", WEB);
    const other = await request(app).options("/api/tasks").set("origin", "http://evil.example");
    expect(ok.status).toBe(204);
    expect(ok.headers["access-control-allow-origin"]).toBe(WEB);
    expect(ok.headers["access-control-allow-credentials"]).toBe("true");
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
