import { readdirSync } from "node:fs";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { openCase, tempRunsDir, testApp, WEB_ORIGIN } from "../helpers.js";

const TOO_LONG = "This message is too long. Keep it under 20,000 characters.";

describe("tickets that are refused", () => {
  it.each([
    ["no message", {}, 400, "Paste the client's message."],
    ["an empty message", { message: "" }, 400, "Paste the client's message."],
    ["only spaces", { message: " \n\t " }, 400, "Paste the client's message."],
    ["a message over the limit", { message: "x".repeat(20_001) }, 413, TOO_LONG],
    ["a message far over the limit", { message: "x".repeat(2_000_000) }, 413, TOO_LONG],
    [
      "a bad email",
      { message: "Help", senderEmail: "ada" },
      400,
      "Enter a valid email address, or leave it empty.",
    ],
  ])("refuses %s and saves nothing", async (_label, body, status, message) => {
    const runsDir = tempRunsDir();

    const res = await request(testApp({ runsDir })).post("/api/cases").send(body);

    expect(res.status).toBe(status);
    expect(res.body.error.message).toBe(message);
    expect(readdirSync(runsDir)).toEqual([]);
  });

  it("accepts a message of exactly 20,000 characters, even multi-byte ones", async () => {
    const opened = await openCase(testApp(), { message: "語".repeat(20_000) });
    expect(opened.ticket.message).toHaveLength(20_000);
  });

  it("refuses a body that isn't JSON", async () => {
    const res = await request(testApp())
      .post("/api/cases")
      .set("content-type", "application/json")
      .send("{oops");
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("The request body is not valid JSON.");
  });

  it("answers a badly encoded address with a 400, not a crash", async () => {
    await request(testApp()).get("/api/cases/%E0").expect(400);
  });

  it("answers an unknown address in the usual error shape", async () => {
    const res = await request(testApp()).get("/nope").expect(404);
    expect(res.body.error.message).toBe("There is nothing at this address.");
  });
});

describe("requests from other websites", () => {
  it.each(["https://evil.test", "http://localhost:3501", "null"])(
    "refuses to open a case for a page on %s",
    async (origin) => {
      const runsDir = tempRunsDir();

      const res = await request(testApp({ runsDir }))
        .post("/api/cases")
        .set("origin", origin)
        .send({ message: "Help" });

      expect(res.status).toBe(403);
      expect(res.headers["access-control-allow-origin"]).toBeUndefined();
      expect(readdirSync(runsDir)).toEqual([]);
    },
  );

  it("refuses to show another site a case, and refuses its preflight", async () => {
    const app = testApp();
    const { id } = await openCase(app);

    await request(app).get(`/api/cases/${id}`).set("origin", "https://evil.test").expect(403);
    await request(app).options("/api/cases").set("origin", "https://evil.test").expect(403);
  });

  // An image or link on another site sends no Origin, but the browser still says where it's from.
  it("refuses a request another site makes without an Origin", async () => {
    const app = testApp();
    const { id } = await openCase(app);
    const get = (from: string) => request(app).get(`/api/cases/${id}`).set("sec-fetch-site", from);

    await get("cross-site").expect(403);
    await get("none").expect(200);
    // localhost to 127.0.0.1 counts as cross-site, but the page is named in Origin.
    await get("cross-site").set("origin", WEB_ORIGIN).expect(200);
  });

  // DNS rebinding: a hostile name that resolves to 127.0.0.1 looks same-origin to the browser.
  it("refuses a request addressed to a name that isn't this computer", async () => {
    const app = testApp();
    const { id } = await openCase(app);

    await request(app).get(`/api/cases/${id}`).set("host", "evil.test:4500").expect(403);
    await request(app).get(`/api/cases/${id}`).set("host", "localhost:4500").expect(200);
  });

  it("lets the triage page in", async () => {
    const app = testApp();

    const preflight = await request(app)
      .options("/api/cases")
      .set("origin", WEB_ORIGIN)
      .set("access-control-request-method", "POST")
      .set("access-control-request-headers", "content-type")
      .expect(204);
    expect(preflight.headers["access-control-allow-origin"]).toBe(WEB_ORIGIN);
    expect(preflight.headers["access-control-allow-headers"]).toBe("content-type");

    const res = await request(app)
      .post("/api/cases")
      .set("origin", WEB_ORIGIN)
      .send({ message: "Help" })
      .expect(201);
    expect(res.headers["access-control-allow-origin"]).toBe(WEB_ORIGIN);
  });
});
