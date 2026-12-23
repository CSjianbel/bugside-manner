import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, test, vi } from "vitest";

const WRAPPER = fileURLToPath(new URL("../src/with-test-db.ts", import.meta.url));

/** A script for the wrapped command: prints the greeting that MySQL sends to every new connection. */
const PRINT_GREETING = `
  const { TEST_DB_HOST: host, TEST_DB_PORT: port } = process.env;
  const socket = require("node:net").connect({ host, port });
  socket.once("data", (data) => { console.log("greeting: " + data.toString("latin1")); socket.end(); });
`;

/** A script for the wrapped command: keeps running until it is stopped. */
const KEEP_RUNNING = `console.log("command started"); setInterval(() => {}, 1000);`;

/**
 * A script for the wrapped command: carries on after Ctrl+C, like `npm run
 * --workspaces`, which moves on to the next workspace. Its child does too.
 */
const CARRY_ON_REGARDLESS = `
  const carryOn = 'process.on("SIGINT", () => {}); setInterval(() => {}, 1000);';
  const child = require("node:child_process").spawn(process.execPath, ["-e", carryOn + 'console.log("command started")'], { stdio: "inherit" });
  console.log("child pid " + child.pid + ".");
  eval(carryOn);
`;

/** Runs the wrapper as a real process, with a small Node script as its command. */
function withTestDb(script: string, env: NodeJS.ProcessEnv = {}) {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", WRAPPER, process.execPath, "-e", script],
    {
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
      // Its own process group, so a test can interrupt it the way a terminal does.
      detached: true,
    },
  );
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  const exitCode = new Promise<number | null>((resolve) => child.once("close", resolve));

  return {
    exitCode,
    output: () => output,
    /** The container this run started, by the name the wrapper reports. */
    container: () => /task-manager-test-db-\w+/.exec(output)?.[0] ?? "no container reported",
    waitForOutput: (text: string) =>
      vi.waitFor(
        () => {
          if (!output.includes(text)) throw new Error(`No "${text}" yet in:\n${output}`);
        },
        { timeout: 120_000, interval: 100 },
      ),
    /** What Ctrl+C does: signals the wrapper and everything it started. */
    pressCtrlC: () => process.kill(-child.pid!, "SIGINT"),
    /** What a supervisor does: signals the wrapper only. */
    terminate: () => child.kill("SIGTERM"),
  };
}

function containerExists(name: string): boolean {
  const names = execFileSync("docker", ["ps", "--all", "--format", "{{.Names}}"], {
    encoding: "utf8",
  });
  return names.split("\n").includes(name);
}

describe.concurrent("with-test-db", () => {
  test("gives the command a running MySQL, passes on its success and cleans up", async ({
    expect,
  }) => {
    const run = withTestDb(PRINT_GREETING);

    expect(await run.exitCode, run.output()).toBe(0);
    expect(run.output()).toMatch(/greeting: .*8\.4\./s);
    expect(run.container()).toMatch(/^task-manager-test-db-/);
    expect(containerExists(run.container())).toBe(false);
  });

  test("passes on the command's exit code when it fails, and cleans up", async ({ expect }) => {
    const run = withTestDb("process.exit(7)");

    expect(await run.exitCode, run.output()).toBe(7);
    expect(run.container()).toMatch(/^task-manager-test-db-/);
    expect(containerExists(run.container())).toBe(false);
  });

  test("cleans up after Ctrl+C while the command runs", async ({ expect }) => {
    const run = withTestDb(KEEP_RUNNING);
    await run.waitForOutput("command started");
    expect(containerExists(run.container())).toBe(true);

    run.pressCtrlC();

    expect(await run.exitCode, run.output()).toBe(130);
    expect(containerExists(run.container())).toBe(false);
  });

  test("cleans up after Ctrl+C while MySQL is still starting", async ({ expect }) => {
    const run = withTestDb(KEEP_RUNNING);
    await run.waitForOutput("task-manager-test-db-");

    run.pressCtrlC();

    expect(await run.exitCode, run.output()).toBe(130);
    expect(run.output()).not.toContain("command started");
    expect(containerExists(run.container())).toBe(false);
  });

  test("stops the command and cleans up when only the wrapper is terminated", async ({
    expect,
  }) => {
    const run = withTestDb(KEEP_RUNNING);
    await run.waitForOutput("command started");

    run.terminate();

    expect(await run.exitCode, run.output()).toBe(143);
    expect(containerExists(run.container())).toBe(false);
  });

  test("ends a command that carries on after Ctrl+C, with everything it started", async ({
    expect,
  }) => {
    const run = withTestDb(CARRY_ON_REGARDLESS);
    await run.waitForOutput("command started");
    const childPid = Number(/child pid (\d+)\./.exec(run.output())?.[1]);

    run.pressCtrlC();

    expect(await run.exitCode, run.output()).toBe(130);
    expect(containerExists(run.container())).toBe(false);
    expect(() => process.kill(childPid, 0)).toThrow("ESRCH");
  });

  test("an interrupted run never looks like a pass", async ({ expect }) => {
    const run = withTestDb(`process.on("SIGINT", () => process.exit(0)); ${KEEP_RUNNING}`);
    await run.waitForOutput("command started");

    run.pressCtrlC();

    expect(await run.exitCode, run.output()).toBe(130);
  });

  test("two runs at once each get their own database, and one leaves the other's alone", async ({
    expect,
  }) => {
    const longRun = withTestDb(KEEP_RUNNING);
    const shortRun = withTestDb(PRINT_GREETING);

    expect(await shortRun.exitCode, shortRun.output()).toBe(0);
    await longRun.waitForOutput("command started");
    expect(longRun.container()).not.toBe(shortRun.container());
    expect(containerExists(shortRun.container())).toBe(false);
    expect(containerExists(longRun.container())).toBe(true);

    longRun.pressCtrlC();
    await longRun.exitCode;
  });

  test("says so in one message when Docker isn't running", async ({ expect }) => {
    const run = withTestDb(PRINT_GREETING, { DOCKER_HOST: "unix:///nowhere/docker.sock" });

    expect(await run.exitCode).toBe(1);
    expect(run.output().trim()).toBe(
      "with-test-db: Docker isn't running, and the tests need it for a throwaway MySQL. Start Docker and try again.",
    );
  });
});
