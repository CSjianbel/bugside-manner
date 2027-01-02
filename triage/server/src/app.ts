import express, { type Express } from "express";
import type { Logger } from "pino";
import { caseRoutes } from "./cases/case-routes.js";
import { createCaseRunner } from "./cases/case-runner.js";
import { createCaseStore } from "./cases/case-store.js";
import type { Investigator } from "./cases/investigator.js";
import type { ReportTarget } from "./cases/report-check.js";
import { errorHandler, HttpError } from "./http/errors.js";
import { ownPageOnly } from "./http/own-page-only.js";

export type AppDeps = {
  log: Logger;
  investigator: Investigator;
  /** The app that is investigated, to check reports against. */
  target: ReportTarget;
  /** Folder the cases are saved in. Holds client messages, so keep it out of git. */
  runsDir: string;
  /** Browser origins of the triage page, the only site allowed to call this API. */
  webOrigins: readonly string[];
};

export function createApp({ log, investigator, target, runsDir, webOrigins }: AppDeps): Express {
  const app = express();
  const cases = createCaseRunner({ log, investigator, target, store: createCaseStore(runsDir) });
  app.disable("x-powered-by");
  app.use(ownPageOnly(webOrigins));
  // Room for the longest message in any script or escaping; the case routes check its length.
  app.use(express.json({ limit: "200kb" }));

  app.use(caseRoutes(cases));

  app.use(() => {
    throw new HttpError(404, "NOT_FOUND", "There is nothing at this address.");
  });
  app.use(errorHandler(log));
  return app;
}
