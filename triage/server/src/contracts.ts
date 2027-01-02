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

/** Where a step looked. "case" is the case itself: its message and its report. */
export const Source = z.enum(["case", "code", "database", "logs", "health"]);
export type Source = z.infer<typeof Source>;

export const Step = z.object({
  at: z.iso.datetime(),
  text: z.string(),
  /** Missing in cases saved before steps had one. */
  source: Source.optional(),
});
export type Step = z.infer<typeof Step>;

/** A place in the app's source that supports the cause. */
export const CodeReference = z.object({
  file: z.string().min(1).describe("Path from the source folder, exactly as the tools show it."),
  line: z.number().int().min(1),
  finding: z.string().min(1).describe("What this line shows, in one sentence."),
});
export type CodeReference = z.infer<typeof CodeReference>;

/**
 * Also the schema the agent must fill in, so the descriptions are for it.
 * Grows into the full report of docs/plan.md section 8 in later tickets.
 */
export const Report = z.object({
  summary: z
    .string()
    .min(1)
    .describe("What is going on, in two or three plain sentences without technical terms."),
  cause: z
    .string()
    .min(1)
    .describe("The most likely cause and how sure you are. Say so if you could not find it."),
  evidence: z
    .array(CodeReference)
    .describe("Lines you read that support the cause. Empty if there are none."),
  nextSteps: z.array(z.string().min(1)).describe("What the engineer should do, in order."),
});
export type Report = z.infer<typeof Report>;

/** What a run used. The cost is the Agent SDK's own estimate, not a bill. */
export const Usage = z.object({
  costUsd: z.number(),
  turns: z.number().int(),
  inputTokens: z.number().int(),
  outputTokens: z.number().int(),
});
export type Usage = z.infer<typeof Usage>;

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
  /** Missing if the run ended before the agent could report it, as in a crash. */
  usage: Usage.optional(),
});
export type CaseRecord = z.infer<typeof CaseRecord>;

/** Everything the case page shows. Every live update is one of these, whole. */
export const CaseView = CaseRecord.extend({ steps: z.array(Step), report: Report.optional() });
export type CaseView = z.infer<typeof CaseView>;

export const ErrorResponse = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
export type ErrorResponse = z.infer<typeof ErrorResponse>;
