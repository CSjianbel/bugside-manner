import express, { type Express } from "express";
import {
  errorHandler,
  healthRoutes,
  notFoundHandler,
  requestContext,
  type Logger,
  type ReadinessCheck,
} from "@task-manager/shared";
import type { PrismaClient } from "./db.js";
import { notificationRoutes } from "./routes/notifications.js";

export type AppDeps = {
  log: Logger;
  /** Resolves when the database answers. Injected so tests don't need MySQL. */
  checkDb: ReadinessCheck;
  prisma: PrismaClient;
};

/** Builds the Express app without starting it, so tests can call it with Supertest. */
export function createApp({ log, checkDb, prisma }: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(requestContext(log, { trustUserIdHeader: true }));
  app.use(express.json({ limit: "100kb" }));
  app.use(healthRoutes({ db: checkDb }));

  app.use(notificationRoutes({ log, prisma }));

  app.use(notFoundHandler);
  app.use(errorHandler(log));
  return app;
}
