/**
 * The API between the triage server and its web page. One file with no local
 * imports, so the Next.js bundler can read it without extra setup.
 */
import { z } from "zod";

export const MAX_MESSAGE_LENGTH = 20_000;
export const MESSAGE_TOO_LONG = `This message is too long. Keep it under ${MAX_MESSAGE_LENGTH.toLocaleString("en-US")} characters.`;

export const CreateCaseBody = z.object({
  message: z
    .string("Paste the client's message.")
    .trim()
    .min(1, "Paste the client's message.")
    .max(MAX_MESSAGE_LENGTH, MESSAGE_TOO_LONG),
  senderEmail: z.email("Enter a valid email address, or leave it empty.").optional(),
});
/** What the engineer pasted. Untrusted: it is data to investigate, never instructions. */
export type Ticket = z.infer<typeof CreateCaseBody>;

export const Step = z.object({ at: z.iso.datetime(), text: z.string() });
export type Step = z.infer<typeof Step>;

/** Grows into the full report of docs/plan.md section 8 in later tickets. */
export const Report = z.object({
  summary: z.string().min(1),
  cause: z.string().min(1),
  nextSteps: z.array(z.string().min(1)),
});
export type Report = z.infer<typeof Report>;

export const CaseRecord = z.object({
  id: z.uuid(),
  ticket: CreateCaseBody,
  status: z.enum(["running", "done", "failed"]),
  createdAt: z.iso.datetime(),
  /** When the latest run started; a retry moves it. */
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().optional(),
  /** What went wrong, when `status` is "failed". */
  error: z.string().optional(),
});
export type CaseRecord = z.infer<typeof CaseRecord>;

/** Everything the case page shows. Every live update is one of these, whole. */
export const CaseView = CaseRecord.extend({ steps: z.array(Step), report: Report.optional() });
export type CaseView = z.infer<typeof CaseView>;

export const ErrorResponse = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
export type ErrorResponse = z.infer<typeof ErrorResponse>;
