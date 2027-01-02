import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createLogTools } from "../../../src/agent/tools/log-tools.js";
import { openLogs } from "../../../src/target/logs.js";
import { LOG_FIELDS as FIELDS, writeFiles } from "../../helpers.js";

/** `npm run with-test-db` starts this container. Its image is already here, so nothing is downloaded. */
const { TEST_DB_CONTAINER } = process.env;
const PROJECT = `triage-test-${randomBytes(4).toString("hex")}`;
let dir: string;

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const compose = (file: string, ...args: string[]) =>
  docker("compose", "--progress", "quiet", "-f", join(dir, file), ...args);

/** A service that logs these lines, a moment apart, and ends. */
const service = (image: string, ...lines: string[]) => ({
  image,
  entrypoint: ["sh", "-c", lines.map((line) => `echo '${line}'; sleep 0.2`).join("; ")],
});

beforeAll(() => {
  if (!TEST_DB_CONTAINER) {
    throw new Error("These tests need Docker. Run them with `npm run test:triage`.");
  }
  const image = docker("inspect", "--format", "{{.Config.Image}}", TEST_DB_CONTAINER);
  dir = mkdtempSync(join(tmpdir(), "triage-compose-"));
  // JSON is valid YAML.
  const services = {
    // Started first, but it answers last.
    shop: service(
      image,
      "Starting up",
      '{"level":"info","service":"other","requestId":"old"}',
      "waiting",
      "waiting",
      "waiting",
      '{"level":"error","requestId":"req-1","path":"/orders"}',
    ),
    "stock-2": service(image, "waiting", '{"level":"info","requestId":"req-1","path":"/count"}'),
  };
  writeFiles(dir, {
    "compose.yml": JSON.stringify({ name: PROJECT, services }),
    "broken.yml": "services: [",
    "empty.yml": JSON.stringify({ name: `${PROJECT}-empty`, services }),
  });
  const long = `{"level":"info","blob":"${"x".repeat(40_000)}","msg":"the-end"}`;
  const longLog = { name: `${PROJECT}-long`, services: { shop: service(image, long) } };
  writeFiles(dir, { "long.yml": JSON.stringify(longLog) });
  // Not detached, so this returns when every container has ended.
  for (const file of ["compose.yml", "long.yml"]) compose(file, "up");
}, 60_000);

afterAll(() => {
  if (!dir) return;
  for (const file of ["compose.yml", "long.yml"]) compose(file, "down", "--timeout", "0");
  rmSync(dir, { recursive: true, force: true });
}, 60_000);

function search(input: object = {}, file = "compose.yml", env = process.env) {
  const config = { path: join(dir, file), fields: FIELDS, healthPaths: [] };
  const logs = openLogs({ source: "docker compose", ...config }, env);
  return createLogTools(logs)[0]!.run(input);
}

/** Searches with a stand-in for Docker that does this, and a limit of one second. */
function searchWith(script: string) {
  writeFiles(dir, { "bin/docker": `#!/bin/sh\n${script}\n` });
  chmodSync(join(dir, "bin/docker"), 0o755);
  const config = { path: "any.yml", fields: FIELDS, healthPaths: [] };
  const logs = openLogs({ source: "docker compose", ...config }, { PATH: join(dir, "bin") }, 1);
  return createLogTools(logs)[0]!.run({});
}

describe("logs from Docker Compose", () => {
  it("shows one request in time order across all services, by the names Compose gives them", async () => {
    const { text } = await search({ requestId: "req-1" });

    expect(text.replace(/20\S+Z/g, "TIME")).toBe(
      [
        'TIME stock-2 {"level":"info","requestId":"req-1","path":"/count"}',
        'TIME shop {"level":"error","requestId":"req-1","path":"/orders"}',
        "[2 lines.]",
      ].join("\n"),
    );
  });

  it("finds lines that aren't JSON, of one service", async () => {
    const { text } = await search({ service: "stock-2", text: "waiting" });

    expect(text).toMatch(/^20\S+Z stock-2 waiting\n\[1 line\.\]$/);
  });

  it("finds lines by time", async () => {
    const { text } = await search({ requestId: "req-1" });
    const [first, second] = [...text.matchAll(/20\S+Z/g)].map(([time]) => time!);

    const early = await search({ requestId: "req-1", to: first!.replace(/\.\d+Z/, ".999Z") });
    expect(early.text).toContain("/count");
    const late = await search({ from: second, requestId: "req-1" });
    expect(late.text).toContain("/orders");
    expect(late.text).not.toContain("/count");
    expect((await search({ from: "2100-01-01T00:00:00Z" })).text).toMatch(/no logs at all/);
  });

  it("says there are no logs when the containers are gone, which Docker doesn't call an error", async () => {
    const { text } = await search({}, "empty.yml");

    expect(text).toMatch(/^\[There are no logs at all/);
  });

  it("fails when Docker can't read the Compose file", async () => {
    await expect(search({}, "broken.yml")).rejects.toThrow(/^The logs could not be read: .*yaml/s);
  });

  it("fails when Docker isn't running or isn't installed", async () => {
    const env = { ...process.env, DOCKER_HOST: "unix:///nowhere.sock" };
    await expect(search({}, "compose.yml", env)).rejects.toThrow(
      /^The logs could not be read: .*connect/is,
    );
    await expect(search({}, "compose.yml", { PATH: "/nowhere" })).rejects.toThrow(
      /^The logs could not be read: .*ENOENT/,
    );
  });

  it("passes on a warning from Docker, because then some logs may be missing", async () => {
    const { text } = await searchWith(
      `echo "shop-1  | 2026-03-01T10:00:00.000000001Z hello"; echo "Can't retrieve logs for stock-1" >&2`,
    );

    expect(text).toMatch(
      /Z shop hello\n\[1 line\. Docker warned: Can't retrieve logs for stock-1\]$/,
    );
  });

  it("keeps the service a line names itself when that isn't its container", async () => {
    const { text } = await search({ requestId: "old" });

    expect(text).toContain('Z shop {"level":"info","service":"other","requestId":"old"}');
  });

  it("stops waiting when Docker has gone but something it started hasn't", async () => {
    const start = Date.now();

    await expect(searchWith("/bin/sleep 6 & exec /bin/sleep 6")).rejects.toThrow(/more than 1 s/);
    expect(Date.now() - start).toBeLessThan(4_000);
  });

  it("stops Docker when it takes too long, and says what to do", async () => {
    const started = join(dir, "started");

    await expect(searchWith(`echo $$ > ${started}\nexec /bin/sleep 30`)).rejects.toThrow(
      /could not be read: .*more than 1 second.*shorter period/,
    );

    const pid = Number(readFileSync(started, "utf8"));
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow("ESRCH"));
  });

  it("puts a line back together that Docker splits because it is long", async () => {
    const { text } = await search({ text: "the-end" }, "long.yml");

    expect(text).toMatch(/^20\S+Z shop \{"level":"info","blob":"x+ \[line cut\]\n\[1 line\.\]$/);
  });

  it.each(["service", "user", "requestId", "text"])(
    "never runs a %s, or passes it to Docker as an option",
    async (name) => {
      const made = join(dir, "made-by-a-search");

      for (const value of [`$(touch ${made})`, `'; touch ${made}; '`, `--help`, `--follow`]) {
        const { text } = await search({ [name]: value });
        expect(text).toMatch(/^\[(No matching lines|There are no logs)/);
      }
      expect(existsSync(made)).toBe(false);
    },
  );
});
