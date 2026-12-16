import { Router, type Response } from "express";
import {
  ApiLoginBody,
  ApiRegisterBody,
  AuthServiceResponse,
  type ApiAuthResponse,
  type Logger,
  type ServiceClient,
} from "@task-manager/shared";
import { clearSessionCookie, setSessionCookie } from "../session.js";
import { parseUpstream } from "../upstream-errors.js";
import { parseInput } from "../validate.js";

export type AuthRouteDeps = {
  log: Logger;
  users: ServiceClient;
  secureCookies: boolean;
};

/**
 * Kept apart from the other auth routes so it can be mounted before the body
 * parser: logout is always 204, whatever body comes with it. It needs no
 * session, so it also works once the token has expired.
 */
export function logoutRoute({ secureCookies }: Pick<AuthRouteDeps, "secureCookies">): Router {
  const router = Router();

  router.post("/api/auth/logout", (_req, res) => {
    clearSessionCookie(res, secureCookies);
    res.status(204).end();
  });

  return router;
}

export function authRoutes({ log, users, secureCookies }: AuthRouteDeps): Router {
  const router = Router();

  /** Has the users service authenticate, then puts its token in the session cookie. */
  async function startSession(res: Response, path: string, input: unknown) {
    const { user, token } = parseUpstream(AuthServiceResponse, await users.post(path, input), {
      service: "users",
      method: "POST",
      path,
    });
    setSessionCookie(res, token, secureCookies);
    log.info({ userId: user.id }, "session started");
    return user;
  }

  router.post("/api/auth/register", async (req, res) => {
    const input = parseInput(ApiRegisterBody, req.body);
    const user = await startSession(res, "/auth/register", input);
    res.status(201).json({ user } satisfies ApiAuthResponse);
  });

  router.post("/api/auth/login", async (req, res) => {
    const input = parseInput(ApiLoginBody, req.body);
    const user = await startSession(res, "/auth/login", input);
    res.json({ user } satisfies ApiAuthResponse);
  });

  return router;
}
