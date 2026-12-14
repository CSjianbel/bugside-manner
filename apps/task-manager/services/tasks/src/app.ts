import express, { type Express } from "express";
import {
  errorHandler,
  healthRoutes,
  notFoundHandler,
  requestContext,
  type ReadinessCheck,
  type ServiceClient,
} from "@task-manager/shared";
import { bodyErrors } from "./body-errors.js";
import { taskRoutes, type TaskRouteDeps } from "./routes.js";

export type AppDeps = TaskRouteDeps & {
  /** Resolves when the database answers. Injected so tests don't need MySQL. */
  checkDb: ReadinessCheck;
  /** Used by the assign endpoint, which is not built yet. */
  notify: ServiceClient;
};

/** Builds the Express app without starting it, so tests can call it with Supertest. */
export function createApp(deps: AppDeps): Express {
  const { log, checkDb } = deps;
  const app = express();
  app.disable("x-powered-by");
  app.use(requestContext(log, { trustUserIdHeader: true }));
  app.use(express.json({ limit: "100kb" }));
  app.use(bodyErrors(log));
  app.use(healthRoutes({ db: checkDb }));
  app.use(taskRoutes(deps));
  app.use(notFoundHandler);
  app.use(errorHandler(log));
  return app;
}
