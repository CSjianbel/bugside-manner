import type { Server } from "node:http";
import type { Express } from "express";
import type { Logger } from "pino";

/**
 * Starts listening and shuts down cleanly on SIGTERM/SIGINT, which Docker
 * sends on `docker compose stop`.
 */
export function startServer(
  app: Express,
  port: number,
  log: Logger,
  onShutdown: () => Promise<void> = async () => {},
): Server {
  const server = app.listen(port, () => log.info({ port }, "listening"));

  const shutdown = (signal: string) => {
    log.info({ signal }, "shutting down");
    server.close(() => {
      onShutdown()
        .catch((err: unknown) => log.error({ err }, "shutdown hook failed"))
        .finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));

  return server;
}
