import type { Report, Source, Ticket, Usage } from "./contracts.js";

export type Run = {
  /** Records one step. It is saved and shown live; await it to keep steps in order. */
  step(text: string, source: Source): Promise<void>;
  /** Records what the run used. Call it even if the run is about to fail. */
  usage(usage: Usage): void;
};

/**
 * Investigates one ticket and returns a report, or throws an error whose
 * message tells the engineer what went wrong. Passed to `createApp`, so tests
 * never call a model.
 */
export type Investigator = (ticket: Ticket, run: Run) => Promise<Report>;
