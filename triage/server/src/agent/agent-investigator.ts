import {
  createSdkMcpServer,
  query as sdkQuery,
  tool as sdkTool,
  type Options,
  type SDKResultMessage,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { once } from "node:events";
import type { Logger } from "pino";
import { z } from "zod";
import type { AgentTool } from "./tools/agent-tool.js";
import type { AppConfig } from "../target/app-config.js";
import { createCodeTools } from "./tools/code-tools.js";
import type { Findings } from "../contracts.js";
import { createDatabaseTools } from "./tools/database-tools.js";
import type { Database } from "../target/database.js";
import { createHealthTool } from "./tools/health-tool.js";
import { describeTicket, INSTRUCTIONS } from "./instructions.js";
import type { Investigator } from "../cases/investigator.js";
import { createLogTools } from "./tools/log-tools.js";
import type { Logs } from "../target/logs.js";
import { findingsSchema } from "../cases/report-check.js";

/** What one run may use. Each limit stops the run by itself. */
export type Limits = { turns: number; usd: number; minutes: number };

export type AgentOptions = {
  app: AppConfig;
  /** Missing for an app without one; then the agent has no database tools. */
  database?: Database;
  /** Missing for an app whose logs can't be read; then the agent can't search them. */
  logs?: Logs;
  log: Logger;
  limits?: Limits;
  /** The environment of the Claude process, which reads its sign-in from here. */
  env?: Options["env"];
  query?: typeof sdkQuery;
};

const DEFAULT_LIMITS: Limits = { turns: 60, usd: 2, minutes: 10 };
/** How long an interrupted session gets to report what it used. */
const INTERRUPT_MS = 5_000;
const SERVER = "triage";
/** Added by the SDK when a report schema is set. It only returns the report. */
const REPORT_TOOL = "StructuredOutput";
const NO_REPORT = "The agent stopped before writing a report.";
const SIGN_IN_ERRORS = ["authentication_failed", "oauth_org_not_allowed"];
const SIGN_IN_HELP =
  "Claude isn't signed in, or refused the key. Set ANTHROPIC_API_KEY where you start the triage server, then restart it. The README has the steps.";

/**
 * Investigates with one Claude agent that can only use our tools. What it may
 * do is decided here and checked against what the session reports, not asked
 * for in the prompt.
 */
export function createAgentInvestigator({
  app,
  database,
  logs,
  log,
  limits = DEFAULT_LIMITS,
  env = process.env,
  query = sdkQuery,
}: AgentOptions): Investigator {
  const tools = [
    ...createCodeTools(app),
    ...(database ? createDatabaseTools(database) : []),
    ...(logs ? createLogTools(logs) : []),
    ...(app.healthUrls.length > 0 ? [createHealthTool(app.healthUrls)] : []),
  ];
  const schema = findingsSchema(app.areas);
  const toolNames = tools.map((tool) => `mcp__${SERVER}__${tool.name}`);

  const fixedOptions = {
    model: "claude-opus-5-6",
    effort: "medium",
    systemPrompt: INSTRUCTIONS,
    outputFormat: { type: "json_schema", schema: z.toJSONSchema(schema, { target: "draft-7" }) },
    cwd: app.files.root,

    // No built-in tools, only ours, and nothing that would need to be asked for.
    tools: [],
    allowedTools: toolNames,
    permissionMode: "dontAsk",

    // Nothing from the engineer's computer: no settings, CLAUDE.md files, connectors or memory.
    settingSources: [],
    strictMcpConfig: true,
    env: {
      ...env,
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    },
    // Otherwise "@/some/file" in a ticket would put that file in the prompt.
    verbatimPrompts: true,
    // A transcript would be a second copy of the client's message, outside `runs/`.
    persistSession: false,

    maxTurns: limits.turns,
    maxBudgetUsd: limits.usd,
  } satisfies Options;

  return async (ticket, run) => {
    // Aborting ends the Claude process. The reason is what the engineer sees.
    const controller = new AbortController();

    /** Runs a tool and shows it in the case. A failure goes to the agent, which can try again. */
    async function useTool(tool: AgentTool, input: unknown) {
      const result = await tool.run(input).then(
        (done) => ({ ...done, isError: false }),
        (err: Error) => ({
          text: err.message,
          step: `Failed: ${err.message}`,
          sighting: undefined,
          isError: true,
        }),
      );
      if (result.sighting) run.saw(result.sighting);
      // A case that can't record its steps must fail, not carry on unseen.
      await run.step(result.step, tool.source).catch((err: unknown) => controller.abort(err));
      return {
        content: [{ type: "text" as const, text: result.text }],
        isError: result.isError,
      };
    }

    const server = createSdkMcpServer({
      name: SERVER,
      tools: tools.map((tool) =>
        sdkTool(tool.name, tool.description, tool.input, (input) => useTool(tool, input)),
      ),
    });

    let timeUp: Error | undefined;
    let timer: NodeJS.Timeout | undefined;
    try {
      const session = query({
        prompt: onePrompt(describeTicket(ticket), controller.signal),
        options: {
          ...fixedOptions,
          mcpServers: { [SERVER]: server },
          abortController: controller,
          stderr: (output) => log.warn({ output }, "output from the Claude process"),
        },
      });
      timer = setTimeout(() => {
        timeUp = stopped(`limit of ${limits.minutes} minutes`);
        // Interrupting makes the session report what it used. If it doesn't answer, end it.
        session.interrupt().catch(() => {});
        timer = setTimeout(() => controller.abort(timeUp), INTERRUPT_MS);
      }, limits.minutes * 60_000);

      let signInFailed = false;
      for await (const message of session) {
        if (message.type === "system" && message.subtype === "init") {
          checkTools(message.tools, [...toolNames, REPORT_TOOL]);
        }
        if (message.type === "assistant" && SIGN_IN_ERRORS.includes(message.error ?? "")) {
          signInFailed = true;
        }
        if (message.type === "result") {
          run.usage({
            costUsd: message.total_cost_usd,
            turns: message.num_turns,
            ...countTokens(message),
          });
          if (timeUp) throw timeUp;
          if (signInFailed) throw new Error(SIGN_IN_HELP);
          const findings = readFindings(message, schema, limits);
          await run.step("Wrote the report", "case");
          return findings;
        }
      }
      throw new Error(NO_REPORT);
    } catch (err) {
      throw controller.signal.aborted ? controller.signal.reason : err;
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  };
}

/** Sends one message and keeps the input open until the run ends: only then can it be interrupted. */
async function* onePrompt(text: string, ended: AbortSignal): AsyncGenerator<SDKUserMessage> {
  yield { type: "user", message: { role: "user", content: text }, parent_tool_use_id: null };
  if (!ended.aborted) await once(ended, "abort");
}

const stopped = (limit: string) =>
  new Error(`Stopped at the ${limit}, before there was a report. Retry, or investigate by hand.`);

/** Throws unless the session has exactly the tools we gave it. */
function checkTools(actual: string[], expected: string[]) {
  const extra = actual.filter((name) => !expected.includes(name));
  const missing = expected.filter((name) => !actual.includes(name));
  if (extra.length > 0) {
    throw new Error(`Stopped: the agent was given unexpected tools: ${extra.join(", ")}.`);
  }
  if (missing.length > 0) {
    throw new Error(`Stopped: the agent is missing tools: ${missing.join(", ")}.`);
  }
}

/** Input includes what was read from and written to the prompt cache. */
function countTokens({ usage }: SDKResultMessage) {
  const { input_tokens, cache_read_input_tokens, cache_creation_input_tokens } = usage;
  return {
    inputTokens: input_tokens + cache_read_input_tokens + cache_creation_input_tokens,
    outputTokens: usage.output_tokens,
  };
}

function readFindings(
  result: SDKResultMessage,
  schema: z.ZodType<Findings>,
  limits: Limits,
): Findings {
  switch (result.subtype) {
    case "success": {
      if (result.is_error) throw new Error(`Claude returned an error: ${result.result}`);
      const findings = schema.safeParse(result.structured_output);
      if (findings.success) return findings.data;
      throw new Error(NO_REPORT);
    }
    case "error_max_turns":
      throw stopped(`limit of ${limits.turns} turns`);
    case "error_max_budget_usd":
      throw stopped(`limit of $${limits.usd}`);
    case "error_max_structured_output_retries":
      throw new Error("The agent could not write a report in the expected shape.");
    default:
      throw new Error(`The investigation failed: ${result.errors.join("; ")}`);
  }
}
