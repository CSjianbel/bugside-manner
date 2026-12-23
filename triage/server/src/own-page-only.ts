import type { RequestHandler } from "express";
import { HttpError } from "./errors.js";

const LOOPBACK_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Lets in only the triage page. There is no login, so without this any website
 * open in the engineer's browser could start cases or read client messages.
 *
 * - `Origin` names the site a script runs on. Browsers always send it on a
 *   cross-site POST. Tools like curl send none and are let through: they
 *   already run on this computer.
 * - `Host` must be this computer. A hostile domain that resolves to 127.0.0.1
 *   (DNS rebinding) counts as same-origin, so the `Origin` check can miss it.
 */
export function ownPageOnly(webOrigins: readonly string[]): RequestHandler {
  return (req, res, next) => {
    const origin = req.header("origin");
    const host = (req.header("host") ?? "").replace(/:\d+$/, "").toLowerCase();
    if (!LOOPBACK_NAMES.has(host) || (origin !== undefined && !webOrigins.includes(origin))) {
      throw new HttpError(403, "FORBIDDEN", "Only the triage page can use this server.");
    }
    if (origin !== undefined) {
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("access-control-allow-headers", "content-type");
      res.setHeader("vary", "origin");
    }
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  };
}
