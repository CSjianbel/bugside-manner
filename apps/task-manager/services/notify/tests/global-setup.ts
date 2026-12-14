import { execSync } from "node:child_process";
import { createConnection } from "node:net";

/** Applies migrations to the test database once before the test run. */
export default async function setup() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const reachable = await new Promise<boolean>((resolve) => {
    const socket = createConnection({ host: url.hostname, port: Number(url.port) });
    socket.once("connect", () => (socket.end(), resolve(true)));
    socket.once("error", () => resolve(false));
  });
  if (!reachable) {
    throw new Error(
      `Test database not reachable at ${url.host}. Start it with:\n` +
        "  docker compose -f apps/task-manager/docker-compose.yml --profile test up -d --wait mysql-test",
    );
  }
  execSync("npx prisma migrate deploy", { stdio: "inherit", env: process.env });
}
