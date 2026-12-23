import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import type { CaseStore } from "./case-store.js";
import { Report, type CaseView, type Ticket } from "./contracts.js";
import type { Investigator } from "./investigator.js";

export type CaseRunnerDeps = { log: Logger; investigator: Investigator; store: CaseStore };

type Listener = (view: CaseView) => void;
type Live = { view: CaseView; listeners: Set<Listener> };

const now = () => new Date().toISOString();

/**
 * Runs investigations. A running case lives in memory and every change is
 * saved before it is shown, so what an engineer sees survives a restart.
 */
export function createCaseRunner({ log, investigator, store }: CaseRunnerDeps) {
  const running = new Map<string, Live>();

  function update(live: Live, view: CaseView) {
    live.view = view;
    for (const listener of live.listeners) listener(view);
  }

  async function investigate({ id, ticket }: CaseView, live: Live): Promise<Report> {
    const result = await investigator(ticket, {
      async step(text) {
        const step = { at: now(), text };
        await store.appendStep(id, step);
        update(live, { ...live.view, steps: [...live.view.steps, step] });
      },
    });
    const report = Report.safeParse(result);
    if (!report.success) throw new Error("The investigation ended without a usable report.");
    await store.saveReport(id, report.data);
    return report.data;
  }

  /** Never rejects: whatever goes wrong ends up on the case, for the engineer to see. */
  async function run(view: CaseView, live: Live): Promise<void> {
    let finished: CaseView;
    try {
      const report = await investigate(view, live);
      finished = { ...live.view, status: "done", report, finishedAt: now() };
    } catch (err) {
      log.warn({ err, caseId: view.id }, "run failed");
      const error = err instanceof Error ? err.message : String(err);
      finished = { ...live.view, status: "failed", error, finishedAt: now() };
    }
    try {
      await store.saveCase(finished);
    } catch (err) {
      log.error({ err, caseId: view.id }, "could not save the finished case");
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
    // Saved as running, but this process isn't running it.
    return {
      ...saved,
      status: "failed",
      error: "The triage server stopped before this run finished.",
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
      const at = now();
      const view: CaseView = {
        id: randomUUID(),
        ticket,
        status: "running",
        createdAt: at,
        startedAt: at,
        steps: [],
      };
      await store.saveCase(view);
      const live: Live = { view, listeners: new Set() };
      running.set(view.id, live);
      void run(view, live);
      return view;
    },

    /** Starts a failed case again. Returns undefined if it didn't fail or is already running. */
    async retry({ id, ticket, createdAt, status }: CaseView): Promise<CaseView | undefined> {
      if (status !== "failed" || running.has(id)) return undefined;
      const view: CaseView = {
        id,
        ticket,
        status: "running",
        createdAt,
        startedAt: now(),
        steps: [],
      };
      const live: Live = { view, listeners: new Set() };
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
