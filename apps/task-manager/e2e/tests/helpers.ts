import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);

export const GATEWAY_URL = process.env.GATEWAY_URL ?? "http://localhost:4000";
export const WEB_URL = process.env.WEB_URL ?? "http://localhost:3000";

const COMPOSE_FILE = fileURLToPath(new URL("../../docker-compose.yml", import.meta.url));

/** Runs `docker compose <args>` against this app's Compose file. */
export async function compose(...args: string[]) {
  return run("docker", ["compose", "-f", COMPOSE_FILE, ...args], { maxBuffer: 20 * 1024 * 1024 });
}

/** Runs one SQL statement in the mysql container as the given login. */
export async function mysqlAs(login: string, password: string, sql: string) {
  return compose(
    "exec",
    "-T",
    "-e",
    `MYSQL_PWD=${password}`,
    "mysql",
    "mysql",
    "-h",
    "127.0.0.1",
    "-u",
    login,
    "-e",
    sql,
  );
}

export type LogLine = { service?: string; requestId?: string; msg?: string; [k: string]: unknown };

/** Reads recent JSON log lines from the given services. Non-JSON lines are skipped. */
export async function readLogs(services: string[], since = "5m"): Promise<LogLine[]> {
  const { stdout } = await compose("logs", "--no-log-prefix", "--since", since, ...services);
  return stdout
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as LogLine];
      } catch {
        return [];
      }
    });
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
