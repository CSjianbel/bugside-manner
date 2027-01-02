import { z } from "zod";
import { count, defineTool, type AgentTool } from "./agent-tool.js";
import {
  LEVELS,
  type Coverage,
  type LogFilter,
  type LogMatches,
  type Logs,
} from "../../target/logs.js";

const text = z.string().trim().min(1).optional();
const time = z.iso.datetime({ offset: true }).optional();

/** The tool for looking up what the app logged. */
export function createLogTools(logs: Logs): AgentTool[] {
  return [
    defineTool({
      name: "search_logs",
      source: "logs",
      description:
        "Finds the app's log lines that match everything you give, in time order. To follow one request through every service, give only its requestId. Lines that aren't JSON have no level, user or request ID, so find those by text, service or time.",
      input: {
        service: text.describe("Only lines of this service."),
        level: z.enum(LEVELS).optional().describe("Only this level or worse."),
        user: text.describe("Only requests of this user, by the ID the app logs."),
        requestId: text,
        text: text.describe("Only lines with this text, ignoring case. Not a pattern."),
        from: time.describe("The start, with a time zone: 2026-03-01T14:00:00Z."),
        to: time.describe("The end, with a time zone."),
      },
      async run({ from, to, ...filter }) {
        if (from && to && new Date(from) > new Date(to)) {
          throw new Error('Nothing was searched: "from" is later than "to".');
        }
        const what = describeSearch({ from, to, ...filter });
        const result = await logs.search({
          ...filter,
          from: from ? new Date(from) : undefined,
          to: to ? new Date(to) : undefined,
        });
        return {
          text: [...result.lines, `[${describeResult(result, filter.service)}]`].join("\n"),
          step: `Searched the logs${what}: ${shortResult(result)}`,
          sighting: { requestIds: result.requestIds },
        };
      },
    }),
  ];
}

/** What was asked, as the end of "Searched the logs". */
function describeSearch(filter: Omit<LogFilter, "from" | "to"> & { from?: string; to?: string }) {
  const { text, service, requestId, user, level, from, to } = filter;
  const what = [
    text && `"${text}"`,
    service && `service "${service}"`,
    requestId && `request "${requestId}"`,
    user && `user "${user}"`,
    level && `level ${level} or worse`,
  ]
    .filter(Boolean)
    .join(", ");
  const period = [from && `from ${from}`, to && `to ${to}`].filter(Boolean).join(" ");
  return (what && ` for ${what}`) + (what && period && ",") + (period && ` ${period}`);
}

/** What the agent has to know about the lines, above all when there are none. */
function describeResult(result: LogMatches, service?: string): string {
  const { hiddenChecks, warning } = result;
  const areHidden = `${hiddenChecks === 1 ? "is" : "are"} hidden.`;
  return [
    describeLines(result, service),
    hiddenChecks > 0 && `${count(hiddenChecks, "passed health check")} ${areHidden}`,
    warning && `Docker warned: ${warning}`,
  ]
    .filter(Boolean)
    .join(" ");
}

function describeLines({ lines, total, searched, services }: LogMatches, service?: string) {
  if (searched.length === 0) {
    return service && services.length > 0
      ? `There are no logs from service "${service}" for what you asked. Services that do: ${services.join(", ")}.`
      : "There are no logs at all for what you asked. They may have been removed or may start later, so this doesn't show that nothing happened.";
  }
  if (total === 0) {
    return [
      "No matching lines. This is what was searched:",
      ...searched.map(describeCoverage),
      service
        ? "Other services weren't searched."
        : "A service that isn't listed has no logs from then, so nothing is known about it.",
    ].join("\n");
  }
  return lines.length < total
    ? `Cut: only the last ${lines.length} of ${total} lines. Filter more, or set "to" to the first time shown to see the ones before.`
    : `${count(total, "line")}.`;
}

function describeCoverage({ service = "(no service)", lines, from, to }: Coverage): string {
  return `${service}: ${count(lines, "line")}${from ? `, from ${from} to ${to}` : ""}`;
}

function shortResult({ lines, total, searched }: LogMatches): string {
  if (searched.length === 0) return "no logs there";
  return lines.length < total ? `last ${lines.length} of ${total} lines` : count(total, "line");
}
