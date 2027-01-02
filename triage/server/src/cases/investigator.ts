import type { Findings, Source, Ticket, Usage } from "../contracts.js";

/** What a tool came across, for checking what the report cites. */
export type Sighting = {
  /** IDs in the app's own log lines or database rows. May hold other texts from a row. */
  requestIds?: readonly string[];
  /** A query that ran without an error. */
  query?: string;
};

export type Run = {
  /** Records one step. It is saved and shown live; await it to keep steps in order. */
  step(text: string, source: Source): Promise<void>;
  /** Notes what was really seen. A request or a query the report cites must be in here. */
  saw(sighting: Sighting): void;
  /** Records what the run used. Call it even if the run is about to fail. */
  usage(usage: Usage): void;
};

/**
 * Investigates one ticket and returns what it found, or throws an error whose
 * message tells the engineer what went wrong. Passed to `createApp`, so tests
 * never call a model.
 */
export type Investigator = (ticket: Ticket, run: Run) => Promise<Findings>;
