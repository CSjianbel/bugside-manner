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

const finding = z.string().min(1).describe("What this shows, in one sentence.");

const CodeEvidence = z.object({
  // Reports saved before there were other kinds don't name one.
  kind: z.literal("code").default("code"),
  file: z.string().min(1).describe("Path from the source folder, exactly as the tools show it."),
  line: z.number().int().min(1),
  finding,
});
const RequestEvidence = z.object({
  kind: z.literal("request"),
  requestId: z.string().trim().min(1).describe("Exactly as the logs or a record show it."),
  finding,
});
const QueryEvidence = z.object({
  kind: z.literal("query"),
  sql: z.string().trim().min(1).describe("A query you ran, exactly as you ran it."),
  finding,
});

/** Something an engineer can look up to see that the cause is right. */
export const Evidence = z.union([CodeEvidence, RequestEvidence, QueryEvidence]);
export type Evidence = z.infer<typeof Evidence>;

/** The root cause, not the fix: data damaged by a bug is a `code_bug`. */
export const Category = z.enum([
  "code_bug",
  "data_issue",
  "restore",
  "client_environment",
  "infrastructure",
  "expected_behavior",
  "needs_info",
]);
export type Category = z.infer<typeof Category>;

export const Confidence = z.enum(["confirmed", "likely", "unknown"]);
export type Confidence = z.infer<typeof Confidence>;

export const Severity = z.enum(["low", "medium", "high"]);
export type Severity = z.infer<typeof Severity>;

/** The area of a problem that is in none of the areas the app lists. */
export const OTHER_AREA = "other";

/**
 * What the agent hands in. Also the schema it must fill in, so the descriptions
 * are for it. The server checks it, which makes it a `Report`.
 */
export const Findings = z.object({
  summary: z
    .string()
    .min(1)
    .describe("What is going on, in two or three plain sentences without technical terms."),
  severity: Severity.describe(
    "high: many clients can't work, data is being lost or exposed, or there is a security problem. medium: someone can't do something they need. low: an annoyance, or nothing is wrong.",
  ),
  impact: z
    .string()
    .min(1)
    .describe(
      "What the client can't do, and whether others are affected. Say so if you don't know, and if it is a security problem.",
    ),
  category: Category.describe("The root cause, not the fix."),
  area: z
    .string()
    .optional()
    .describe(
      `The part of the app the client was using, not where the cause is. "${OTHER_AREA}" if none fits.`,
    ),
  cause: z
    .string()
    .min(1)
    .describe("The root cause, or what you know and don't know if you could not find it."),
  confidence: Confidence.describe(
    "confirmed: evidence you cite proves it. likely: it fits the evidence best, but something is unproven. unknown: you could not find the cause.",
  ),
  evidence: z
    .array(Evidence)
    .describe(
      "What supports the cause. Each item is looked up afterwards. Empty if there is none.",
    ),
  ruledOut: z
    .array(
      z.object({
        explanation: z.string().min(1).describe("What else it could have been."),
        reason: z.string().min(1).describe("What you found that speaks against it."),
      }),
    )
    .describe("Explanations you tested and dropped. Leave out any you didn't test."),
  nextSteps: z
    .array(z.string().min(1))
    .describe("What the engineer should do, in order, the most important first."),
  codeFix: z
    .object({
      description: z.string().min(1).describe("What to change, where, and why that fixes it."),
      snippet: z.string().min(1).describe("The changed lines only, not a patch."),
    })
    .optional()
    .describe("Only when code has to change."),
  draftReply: z
    .string()
    .min(1)
    .describe("A reply to the client, for the engineer to check and send."),
});
export type Findings = z.infer<typeof Findings>;

/** Whether the server could look it up. That it exists doesn't prove the cause. */
const checked = { found: z.boolean().optional() };

/** What the case page shows: the findings, checked. Older reports miss the optional parts. */
export const Report = Findings.partial({
  severity: true,
  impact: true,
  category: true,
  confidence: true,
  ruledOut: true,
  draftReply: true,
}).extend({
  evidence: z.array(
    z.union([
      CodeEvidence.extend(checked),
      RequestEvidence.extend(checked),
      QueryEvidence.extend(checked),
    ]),
  ),
  /** The agent said "confirmed", but the server found none of its evidence. */
  confidenceLowered: z.boolean().optional(),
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
