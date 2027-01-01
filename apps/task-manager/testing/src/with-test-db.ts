/**
 * Runs a command against a MySQL of its own, then removes that MySQL.
 *
 *   npm run with-test-db -- npm test -w @task-manager/tasks
 *
 * The command finds the database through TEST_DB_HOST, TEST_DB_PORT and
 * TEST_DB_CONTAINER, and its exit code becomes this command's exit code.
 */
import { execFileSync, spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { randomBytes } from "node:crypto";
import { constants } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const COMPOSE_FILE = fileURLToPath(new URL("../../docker-compose.yml", import.meta.url));
const INIT_SCRIPTS = fileURLToPath(new URL("../../db/init", import.meta.url));
const START_TIMEOUT_MS = 120_000;
const STOP_GRACE_MS = 5_000;

/** Ends the run early with an exit code, and a message if there is something to say. */
class Stop extends Error {
  constructor(
    readonly exitCode: number,
    message = "",
  ) {
    super(message);
  }
}

let interruptedBy: NodeJS.Signals | undefined;
let runningCommand: ChildProcess | undefined;

// With these handlers a signal no longer ends this process, so the container
// is always removed. The command is stopped instead, and its end ends the run.
// Some commands carry on, such as `npm run --workspaces`, which moves on to the
// next workspace, so after a grace period the command is killed.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    if (!interruptedBy) setTimeout(killCommand, STOP_GRACE_MS).unref();
    interruptedBy ??= signal;
    // In a terminal, Ctrl+C has already reached the command. A second SIGINT
    // makes some tools quit without cleaning up.
    if (signal === "SIGINT" && process.stdin.isTTY) return;
    runningCommand?.kill(signal);
  });
}
// A closed terminal can't be written to. That must not stop the cleanup.
process.stderr.on("error", () => {});

/** Kills the command and everything it started, parents first so they can't start more. */
function killCommand(): void {
  if (!runningCommand?.pid) return;
  const processes = execFileSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number));
  const tree = [runningCommand.pid];
  // The list grows while it is walked, so it reaches every generation.
  for (const parent of tree) {
    for (const [pid, ppid] of processes) if (pid && ppid === parent) tree.push(pid);
  }
  for (const pid of tree) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // It has ended in the meantime.
    }
  }
}

function log(message: string): void {
  console.error(`with-test-db: ${message}`);
}

const signalExitCode = (signal: NodeJS.Signals) => 128 + constants.signals[signal];

function stopIfInterrupted(): void {
  if (interruptedBy) throw new Stop(signalExitCode(interruptedBy));
}

interface Result {
  code: number;
  stdout: string;
  stderr: string;
}

function docker(args: string[], options: SpawnOptions = {}): Promise<Result> {
  return new Promise((resolve) => {
    const child = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"], ...options });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk) => (stdout += chunk));
    child.stderr?.on("data", (chunk) => (stderr += chunk));
    child.once("error", (error) => resolve({ code: 127, stdout, stderr: error.message }));
    child.once("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

async function dockerOrStop(args: string[], options?: SpawnOptions): Promise<string> {
  const { code, stdout, stderr } = await docker(args, options);
  stopIfInterrupted();
  if (code !== 0) throw new Stop(1, `\`docker ${args[0]}\` failed. ${stderr.trim()}`);
  return stdout.trim();
}

/** The stack's own MySQL image, so tests run on the same version. Downloads it if needed. */
async function findImage(): Promise<string> {
  const reachable = await docker(["version", "--format", "{{.Server.Version}}"]);
  stopIfInterrupted();
  if (reachable.code !== 0) {
    throw new Stop(
      1,
      "Docker isn't running, and the tests need it for a throwaway MySQL. Start Docker and try again.",
    );
  }
  const image = await dockerOrStop(["compose", "-f", COMPOSE_FILE, "config", "--images", "mysql"]);
  if ((await docker(["image", "inspect", image])).code !== 0) {
    stopIfInterrupted();
    log(`downloading ${image}`);
    await dockerOrStop(["pull", "--quiet", image]);
  }
  return image;
}

/** Starts MySQL and returns the port that Docker picked for it. */
async function startMysql(name: string, image: string): Promise<string> {
  await dockerOrStop(
    [
      ...["run", "--detach", "--name", name],
      ...["--publish", `${HOST}::3306`],
      ...["--tmpfs", "/var/lib/mysql"],
      ...["--volume", `${INIT_SCRIPTS}:/docker-entrypoint-initdb.d:ro`],
      ...["--env", "MYSQL_ROOT_PASSWORD=root_dev_pw"],
      // The logins that each service's prisma.config.ts uses.
      ...["--env", "USERS_DB_PASSWORD=users_dev_pw"],
      ...["--env", "TASKS_DB_PASSWORD=tasks_dev_pw"],
      ...["--env", "NOTIFY_DB_PASSWORD=notify_dev_pw"],
      image,
    ],
    // Out of reach of Ctrl+C: a half-finished `docker run` could still create
    // the container after the cleanup has looked for it.
    { detached: true },
  );

  const deadline = Date.now() + START_TIMEOUT_MS;
  // Over TCP, not the socket: while the init scripts run, MySQL has no
  // networking, so this only passes once they have finished.
  while ((await docker(["exec", name, "mysqladmin", "ping", "-h", HOST, "--silent"])).code !== 0) {
    stopIfInterrupted();
    if (Date.now() > deadline) {
      const logs = await docker(["logs", "--tail", "20", name]);
      throw new Stop(1, `MySQL did not start. Its last log lines:\n${logs.stdout}${logs.stderr}`);
    }
    await sleep(250);
  }

  const address = await dockerOrStop(["port", name, "3306/tcp"]);
  return address.slice(address.lastIndexOf(":") + 1);
}

function runCommand(
  command: string,
  args: string[],
  database: { port: string; container: string },
): Promise<number> {
  return new Promise((resolve, reject) => {
    runningCommand = spawn(command, args, {
      stdio: "inherit",
      env: {
        ...process.env,
        TEST_DB_HOST: HOST,
        TEST_DB_PORT: database.port,
        // For scripts that run inside the MySQL container.
        TEST_DB_CONTAINER: database.container,
      },
    });
    runningCommand.once("error", (error) => reject(new Stop(127, error.message)));
    runningCommand.once("close", (code, signal) => {
      runningCommand = undefined;
      resolve(code ?? signalExitCode(signal ?? "SIGTERM"));
    });
  });
}

async function removeContainer(name: string): Promise<void> {
  // Out of reach of an impatient second Ctrl+C.
  const { code, stderr } = await docker(["rm", "--force", "--volumes", name], { detached: true });
  if (code !== 0 && !stderr.includes("No such container")) {
    log(`could not remove ${name}: ${stderr.trim()}`);
  }
}

async function main([command, ...args]: string[]): Promise<number> {
  if (!command) throw new Stop(1, "usage: npm run with-test-db -- <command> [args]");

  const image = await findImage();
  const name = `task-manager-test-db-${randomBytes(4).toString("hex")}`;
  log(`starting ${name}`);
  try {
    const port = await startMysql(name, image);
    log(`ready: TEST_DB_HOST=${HOST} TEST_DB_PORT=${port} TEST_DB_CONTAINER=${name}`);
    const exitCode = await runCommand(command, args, { port, container: name });
    stopIfInterrupted(); // so an interrupted run never looks like a pass
    return exitCode;
  } finally {
    await removeContainer(name);
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof Stop)) throw error;
  if (error.message) log(error.message);
  process.exitCode = error.exitCode;
}
