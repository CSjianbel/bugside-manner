import express, { type Express } from "express";
import type { Logger } from "pino";
import { createCaseRunner } from "./cases/case-runner.js";
import { createCaseStore } from "./cases/case-store.js";
import { CreateCaseBody, type CaseView, type Ticket } from "./contracts.js";
import { errorHandler, HttpError } from "./http/errors.js";
import type { Investigator } from "./cases/investigator.js";
import { ownPageOnly } from "./http/own-page-only.js";
import type { ReportTarget } from "./cases/report-check.js";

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
  // Room for the longest message in any script or escaping; its length is checked below.
  app.use(express.json({ limit: "200kb" }));

  async function findCase(id: string): Promise<CaseView> {
    const view = await cases.get(id);
    if (!view) throw new HttpError(404, "NOT_FOUND", "There is no case with this ID.");
    return view;
  }

  app.post("/api/cases", async (req, res) => {
    res.status(201).json(await cases.open(parseTicket(req.body)));
  });

  app.get("/api/cases/:id", async (req, res) => {
    res.json(await findCase(req.params.id));
  });

  // Every event is the whole case, so a page that reconnects needs no catching up.
  app.get("/api/cases/:id/events", async (req, res) => {
    const send = (view: CaseView) => {
      res.write(`data: ${JSON.stringify(view)}\n\n`);
      if (view.status !== "running") res.end();
    };
    // Follow before loading: a run that ends in between would never be reported.
    const following = cases.follow(req.params.id, send);
    const current = following?.current ?? (await findCase(req.params.id));
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    send(current);
    if (following) res.on("close", following.stop);
    else res.end();
  });

  app.post("/api/cases/:id/retry", async (req, res) => {
    const view = await cases.retry(await findCase(req.params.id));
    if (!view) throw new HttpError(409, "NOT_FAILED", "Only a failed case can be retried.");
    res.json(view);
  });

  app.use(() => {
    throw new HttpError(404, "NOT_FOUND", "There is nothing at this address.");
  });
  app.use(errorHandler(log));
  return app;
}

function parseTicket(body: unknown): Ticket {
  const parsed = CreateCaseBody.safeParse(body ?? {});
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0]!;
  throw issue.code === "too_big"
    ? new HttpError(413, "TOO_LARGE", issue.message)
    : new HttpError(400, "VALIDATION_FAILED", issue.message);
}
