import cookieParser from "cookie-parser";
import type { RequestHandler } from "express";
import { errors, jwtVerify } from "jose";
import { HttpError, Id, SESSION_COOKIE, setContextUserId, type Logger } from "@task-manager/shared";

/**
 * Guards a session route: verifies the JWT in the session cookie and puts its
 * user ID in the request context, which the shared client forwards as
 * x-user-id. Attach it to each session route, never app-wide.
 */
export function requireSession(jwtSecret: string, log: Logger): RequestHandler[] {
  const key = new TextEncoder().encode(jwtSecret);

  // `reason` is a fixed string or a jose error code: never anything from the token.
  function reject(reason: string): never {
    log.warn({ reason }, "authentication failed");
    throw new HttpError(401, "UNAUTHENTICATED", "Sign in to continue");
  }

  const verify: RequestHandler = async (req, _res, next) => {
    // cookie-parser turns a `j:` cookie into an object, so this may not be a string.
    const token: unknown = req.cookies[SESSION_COOKIE];
    if (typeof token !== "string" || token === "") reject("no session cookie");

    let sub: unknown;
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: ["HS256"],
        requiredClaims: ["sub", "exp"],
      });
      sub = payload.sub;
    } catch (err) {
      if (!(err instanceof errors.JOSEError)) throw err;
      reject(err.code);
    }

    const userId = Id.safeParse(sub);
    if (!userId.success) reject("sub is not a user id");
    setContextUserId(userId.data);
    next();
  };

  return [cookieParser(), verify];
}
