import express, { type Express } from "express";
import {
  errorHandler,
  healthRoutes,
  notFoundHandler,
  requestContext,
  type Logger,
  type ServiceClient,
} from "@task-manager/shared";

export type Upstreams = {
  users: ServiceClient;
  tasks: ServiceClient;
  notify: ServiceClient;
};

export type AppDeps = {
  log: Logger;
  upstreams: Upstreams;
  /** Browser origin allowed to call the API with cookies (the web app). */
  webOrigin: string;
};

/**
 * The only public entry point. It assigns the request ID that every service
 * logs. It does NOT trust an incoming x-user-id header: identity will come
 * from the session cookie (phase 2).
 */
export function createApp({ log, upstreams, webOrigin }: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(requestContext(log, { trustUserIdHeader: false }));

  // CORS for the web app. Credentials are allowed because login uses a cookie.
  app.use((req, res, next) => {
    if (req.header("origin") === webOrigin) {
      res.setHeader("access-control-allow-origin", webOrigin);
      res.setHeader("access-control-allow-credentials", "true");
      res.setHeader("access-control-allow-headers", "content-type, x-request-id");
      res.setHeader("access-control-allow-methods", "GET, POST, PATCH, DELETE, OPTIONS");
      res.setHeader("access-control-expose-headers", "x-request-id");
      res.setHeader("vary", "origin");
    }
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: "100kb" }));

  // Ready only when every service is ready. Calls go through the shared
  // client, so each service logs this request under the same request ID.
  app.use(
    healthRoutes({
      users: async () => void (await upstreams.users.get("/ready")),
      tasks: async () => void (await upstreams.tasks.get("/ready")),
      notify: async () => void (await upstreams.notify.get("/ready")),
    }),
  );

  // Auth and /api/* routes are added in phase 2.

  app.use(notFoundHandler);
  app.use(errorHandler(log));
  return app;
}
