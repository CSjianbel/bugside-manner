import { beforeAll, describe, expect, it } from "vitest";
import { Browser, PASSWORD, register, type Person } from "./api.js";
import { WEB_URL } from "./helpers.js";

describe("accounts and sessions", () => {
  let ada: Person;
  let bo: Person;

  beforeAll(async () => {
    ada = await register("Ada Fixture");
    bo = await register("Bo Sample");
  });

  it("logs in with an httpOnly cookie, and never puts the token in the body", async () => {
    for (const person of [ada, bo]) {
      const browser = new Browser();
      const res = await browser.post("/api/auth/login", {
        email: person.email,
        password: PASSWORD,
      });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        user: expect.objectContaining({ id: person.id, email: person.email, name: person.name }),
      });
      const cookie = res.headers.getSetCookie().join("\n");
      expect(cookie).toMatch(/^session=[^;]+;/);
      expect(cookie).toContain("HttpOnly");
      expect(cookie).toContain("SameSite=Lax");

      const me = await browser.get("/api/me");
      expect(me.status).toBe(200);
      expect(JSON.stringify(me.body)).toContain(person.id);
      expect(JSON.stringify(me.body)).not.toMatch(/password/i);
    }
  });

  it("logout clears the cookie, and /api/me then answers 401", async () => {
    const browser = new Browser();
    await browser.post("/api/auth/login", { email: ada.email, password: PASSWORD });

    const res = await browser.post("/api/auth/logout");

    expect(res.status).toBe(204);
    expect(res.headers.getSetCookie().join("\n")).toMatch(/^session=;.*Max-Age=0/);
    expect((await browser.get("/api/me")).status).toBe(401);
  });

  it("refuses a wrong password, a taken email and a forged identity", async () => {
    const browser = new Browser();

    const wrong = await browser.post("/api/auth/login", {
      email: ada.email,
      password: "nope-nope",
    });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe("INVALID_CREDENTIALS");

    const taken = await browser.post("/api/auth/register", {
      email: ada.email,
      name: "Someone Else",
      password: PASSWORD,
    });
    expect(taken.status).toBe(409);
    expect(taken.body.error.details.fieldErrors.email).toHaveLength(1);

    const forged = await browser.request("GET", "/api/me", undefined, { "x-user-id": ada.id });
    expect(forged.status).toBe(401);
  });

  it("does not expose internal routes", async () => {
    for (const path of [`/users/${ada.id}`, `/api/users?ids=${ada.id}`, "/notifications"]) {
      expect((await bo.browser.get(path)).status).toBe(404);
    }
  });

  it("answers an oversized body with 413, not a server error", async () => {
    const res = await new Browser().post("/api/auth/login", {
      email: ada.email,
      password: "a".repeat(200_000),
    });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("answers the web app's preflight with credentials allowed", async () => {
    const res = await new Browser().request("OPTIONS", "/api/tasks", undefined, {
      origin: WEB_URL,
      "access-control-request-method": "PATCH",
      "access-control-request-headers": "content-type",
    });

    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(WEB_URL);
    expect(res.headers.get("access-control-allow-credentials")).toBe("true");
    expect(res.headers.get("access-control-allow-methods")).toContain("PATCH");
    expect(res.headers.get("access-control-allow-headers")).toContain("content-type");
  });
});
