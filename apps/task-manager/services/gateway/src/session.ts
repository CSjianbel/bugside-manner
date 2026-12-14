import type { CookieOptions, Response } from "express";
import { SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from "@task-manager/shared";

// Set and clear share these: a browser only replaces a cookie whose path matches.
function cookieOptions(secure: boolean): CookieOptions {
  return { httpOnly: true, sameSite: "lax", path: "/", secure };
}

export function setSessionCookie(res: Response, token: string, secure: boolean): void {
  res.cookie(SESSION_COOKIE, token, {
    ...cookieOptions(secure),
    maxAge: SESSION_MAX_AGE_SECONDS * 1000,
  });
}

export function clearSessionCookie(res: Response, secure: boolean): void {
  // Not res.clearCookie: the contract asks for Max-Age=0.
  res.cookie(SESSION_COOKIE, "", { ...cookieOptions(secure), maxAge: 0 });
}
