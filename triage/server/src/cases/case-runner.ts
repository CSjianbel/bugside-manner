import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import type { CaseStore } from "./case-store.js";
import type { CaseView, Report, Ticket } from "../contracts.js";
import type { Investigator } from "./investigator.js";
import { createReportCheck, type ReportTarget } from "./report-check.js";

export type CaseRunnerDeps = {
  log: Logger;
  investigator: Investigator;
  /** The app that is investigated, to check reports against. */
  target: ReportTarget;
  store: CaseStore;
};

export type CaseRunner = ReturnType<typeof createCaseRunner>;

type Listener = (view: CaseView) => void;
type Live = { view: CaseView; listeners: Set<Listener> };

const now = () => new Date().toISOString();

function newRun(of: Pick<CaseView, "id" | "ticket"> & { createdAt?: string }): Live {
  const startedAt = now();
  const view: CaseView = { createdAt: startedAt, ...of, status: "running", startedAt, steps: [] };
  return { view, listeners: new Set() };
}

/**
 * Runs investigations. A running case lives in memory and every change is
 * saved before it is shown, so what an engineer sees survives a restart.
 */
export function createCaseRunner({ log, investigator, target, store }: CaseRunnerDeps) {
  const running = new Map<string, Live>();

  function update(live: Live, view: CaseView) {
    live.view = view;
    for (const listener of live.listeners) listener(view);
  }

  async function investigate({ id, ticket }: CaseView, live: Live): Promise<Report> {
    const { saw, check } = createReportCheck(target);
    const result = await investigator(ticket, {
      saw,
      async step(text, source) {
        // A step that arrives after its run ended must not land in a later run.
        if (running.get(id) !== live) return;
        const step = { at: now(), text, source };
        await store.appendStep(id, step);
        update(live, { ...live.view, steps: [...live.view.steps, step] });
      },
      usage(usage) {
        // Saved with the rest of the case when the run ends.
        live.view = { ...live.view, usage };
      },
    });
    const report = await check(result);
    await store.saveReport(id, report);
    return report;
  }

  /** Never rejects: whatever goes wrong ends up on the case, for the engineer to see. */
  async function run(view: CaseView, live: Live): Promise<void> {
    let finished: CaseView;
    try {
      const report = await investigate(view, live);
      finished = { ...live.view, status: "done", report, finishedAt: now() };
      await store.saveCase(finished);
    } catch (err) {
      log.warn({ err, caseId: view.id }, "run failed");
      const error = err instanceof Error ? err.message : String(err);
      finished = { ...live.view, status: "failed", error, finishedAt: now() };
      await store.saveCase(finished).catch((saveErr: unknown) => {
        log.error({ err: saveErr, caseId: view.id }, "could not save the failed case");
      });
    }
    running.delete(view.id);
    update(live, finished);
    log.info({ caseId: view.id, status: finished.status }, "run finished");
  }

  async function get(id: string): Promise<CaseView | undefined> {
    const saved = running.has(id) ? undefined : await store.load(id);
    const live = running.get(id);
    if (live) return live.view;
    if (saved?.status !== "running") return saved;
    // Saved as running, but nothing is running it.
    return {
      ...saved,
      status: "failed",
      error: "This run was cut short: the triage server stopped or couldn't save the result.",
    };
  }

  return {
    get,

    /**
     * Calls `listener` on every change until the run ends; the last call has the
     * final status. Returns undefined if the case isn't running. `current` and the
     * subscription are taken together, so no change falls between them.
     */
    follow(id: string, listener: Listener) {
      const live = running.get(id);
      if (!live) return undefined;
      live.listeners.add(listener);
      return { current: live.view, stop: () => void live.listeners.delete(listener) };
    },

    async open(ticket: Ticket): Promise<CaseView> {
      const live = newRun({ id: randomUUID(), ticket });
      const { view } = live;
      await store.saveCase(view);
      running.set(view.id, live);
      void run(view, live);
      return view;
    },

    /** Starts a failed case again. Returns undefined if it didn't fail or is already running. */
    async retry({ id, ticket, createdAt, status }: CaseView): Promise<CaseView | undefined> {
      if (status !== "failed" || running.has(id)) return undefined;
      const live = newRun({ id, ticket, createdAt });
      const { view } = live;
      // No await between the check and this, so a second retry can't also pass it.
      running.set(id, live);
      try {
        await store.clearRun(id);
        await store.saveCase(view);
      } catch (err) {
        running.delete(id);
        throw err;
      }
      void run(view, live);
      return view;
    },
  };
}
