import express, { type Express } from "express";
import {
  errorHandler,
  healthRoutes,
  notFoundHandler,
  requestContext,
  type Logger,
  type ReadinessCheck,
} from "@task-manager/shared";

export type AppDeps = {
  log: Logger;
  /** Resolves when the database answers. Injected so tests don't need MySQL. */
  checkDb: ReadinessCheck;
};

/** Builds the Express app without starting it, so tests can call it with Supertest. */
export function createApp({ log, checkDb }: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(requestContext(log, { trustUserIdHeader: true }));
  app.use(express.json({ limit: "100kb" }));
  app.use(healthRoutes({ db: checkDb }));

  // Routes for users, teams and members are added in phase 2.

  app.use(notFoundHandler);
  app.use(errorHandler(log));
  return app;
}
