import express, { type Express } from "express";
import {
  APP_VERSION_HEADER,
  errorHandler,
  healthRoutes,
  notFoundHandler,
  requestContext,
  type Logger,
  type ServiceClient,
} from "@task-manager/shared";
import { requireSession } from "./auth-middleware.js";
import { clientSignals } from "./client-signals.js";
import { handleRequestErrors } from "./request-errors.js";
import { authRoutes, logoutRoute } from "./routes/auth.js";
import { meRoutes } from "./routes/me.js";
import { notificationRoutes } from "./routes/notifications.js";
import { taskRoutes } from "./routes/tasks.js";
import { teamRoutes } from "./routes/teams.js";
import { passThroughClientErrors } from "./upstream-errors.js";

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
  /** Secret the users service signs session JWTs with. */
  jwtSecret: string;
  /** Adds `Secure` to the session cookie (production, where the site is HTTPS). */
  secureCookies: boolean;
};

/**
 * The only public entry point. It assigns the request ID that every service
 * logs. It does NOT trust an incoming x-user-id header: identity comes only
 * from the session cookie.
 */
export function createApp(deps: AppDeps): Express {
  const { log, upstreams, webOrigin, jwtSecret, secureCookies } = deps;
  const app = express();
  const session = requireSession(jwtSecret, log);
  app.disable("x-powered-by");
  app.use(requestContext(log, { trustUserIdHeader: false, logFields: clientSignals }));

  // CORS for the web app. Credentials are allowed because login uses a cookie.
  app.use((req, res, next) => {
    if (req.header("origin") === webOrigin) {
      res.setHeader("access-control-allow-origin", webOrigin);
      res.setHeader("access-control-allow-credentials", "true");
      res.setHeader(
        "access-control-allow-headers",
        `content-type, x-request-id, ${APP_VERSION_HEADER}`,
      );
      res.setHeader("access-control-allow-methods", "GET, POST, PATCH, DELETE, OPTIONS");
      // The version header makes every request need a preflight, so let browsers reuse one.
      res.setHeader("access-control-max-age", "600");
      res.setHeader("access-control-expose-headers", "x-request-id");
      res.setHeader("vary", "origin");
    }
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  // Before the body parser, so a bad body can't stop a logout.
  app.use(logoutRoute({ secureCookies }));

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

  app.use(authRoutes({ log, users: upstreams.users, secureCookies }));
  app.use(meRoutes({ log, users: upstreams.users, secureCookies, requireSession: session }));
  app.use(teamRoutes({ log, users: upstreams.users, requireSession: session }));

  app.use(taskRoutes({ log, tasks: upstreams.tasks, requireSession: session }));

  app.use(notificationRoutes({ log, notify: upstreams.notify, requireSession: session }));

  app.use(notFoundHandler);
  app.use(passThroughClientErrors);
  app.use(handleRequestErrors);
  app.use(errorHandler(log));
  return app;
}
