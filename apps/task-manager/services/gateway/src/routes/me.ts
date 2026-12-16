import { Router, type RequestHandler } from "express";
import {
  getContext,
  HttpError,
  UserResponse,
  type ApiMeResponse,
  type Logger,
  type ServiceClient,
} from "@task-manager/shared";
import { clearSessionCookie } from "../session.js";
import { isUpstreamNotFound, parseUpstream } from "../upstream-errors.js";

export type MeRouteDeps = {
  log: Logger;
  users: ServiceClient;
  secureCookies: boolean;
  requireSession: RequestHandler[];
};

export function meRoutes({ log, users, secureCookies, requireSession }: MeRouteDeps): Router {
  const router = Router();

  router.get("/api/me", ...requireSession, async (_req, res) => {
    // Set by requireSession, and checked there to be a UUID.
    const path = `/users/${getContext()?.userId}`;
    let body: unknown;
    try {
      body = await users.get(path);
    } catch (err) {
      if (!isUpstreamNotFound(err)) throw err;
      // The token is still valid but its user is gone, so end the session.
      log.warn("session user no longer exists");
      clearSessionCookie(res, secureCookies);
      throw new HttpError(401, "UNAUTHENTICATED", "Sign in to continue");
    }
    const user = parseUpstream(UserResponse, body, { service: "users", method: "GET", path });
    res.json(user satisfies ApiMeResponse);
  });

  return router;
}
