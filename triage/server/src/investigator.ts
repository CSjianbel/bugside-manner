import type { Report, Ticket } from "./contracts.js";

export type Run = {
  /** Records one step. It is saved and shown live; await it to keep steps in order. */
  step(text: string): Promise<void>;
};

/**
 * Investigates one ticket and returns a report, or throws an error whose
 * message tells the engineer what went wrong. Passed to `createApp`, so tests
 * never call a model.
 */
export type Investigator = (ticket: Ticket, run: Run) => Promise<Report>;
