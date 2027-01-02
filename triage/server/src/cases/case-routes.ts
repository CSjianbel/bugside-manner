import { Router } from "express";
import { CreateCaseBody, type CaseView, type Ticket } from "../contracts.js";
import { HttpError } from "../http/errors.js";
import type { CaseRunner } from "./case-runner.js";

/** Opening, reading, following and retrying cases. */
export function caseRoutes(cases: CaseRunner): Router {
  const router = Router();

  async function findCase(id: string): Promise<CaseView> {
    const view = await cases.get(id);
    if (!view) throw new HttpError(404, "NOT_FOUND", "There is no case with this ID.");
    return view;
  }

  router.post("/api/cases", async (req, res) => {
    res.status(201).json(await cases.open(parseTicket(req.body)));
  });

  router.get("/api/cases/:id", async (req, res) => {
    res.json(await findCase(req.params.id));
  });

  // Every event is the whole case, so a page that reconnects needs no catching up.
  router.get("/api/cases/:id/events", async (req, res) => {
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

  router.post("/api/cases/:id/retry", async (req, res) => {
    const view = await cases.retry(await findCase(req.params.id));
    if (!view) throw new HttpError(409, "NOT_FAILED", "Only a failed case can be retried.");
    res.json(view);
  });

  return router;
}

function parseTicket(body: unknown): Ticket {
  const parsed = CreateCaseBody.safeParse(body ?? {});
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0]!;
  throw issue.code === "too_big"
    ? new HttpError(413, "TOO_LARGE", issue.message)
    : new HttpError(400, "VALIDATION_FAILED", issue.message);
}
