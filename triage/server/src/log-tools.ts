import { z } from "zod";
import { defineTool, type AgentTool } from "./agent-tool.js";
import { LEVELS, type LogMatches, type Logs } from "./logs.js";

const text = z.string().trim().min(1).optional();
const time = z.iso.datetime({ offset: true }).optional();

/** The tool for looking up what the app logged. */
export function createLogTools(logs: Logs): AgentTool[] {
  return [
    defineTool({
      name: "search_logs",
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
        const what = describeSearch({ from, to, ...filter });
        const result = await logs.search({
          ...filter,
          from: from ? new Date(from) : undefined,
          to: to ? new Date(to) : undefined,
        });
        return {
          text: [...result.lines, `[${describeResult(result, filter.service)}]`].join("\n"),
          step: `Searched the logs${what}: ${shortResult(result)}`,
        };
      },
    }),
  ];
}

/** What was asked, as the end of "Searched the logs". */
function describeSearch(filter: Record<string, string | undefined>): string {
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
  const { lines, total, hiddenChecks, searched, services } = result;
  if (searched.lines === 0) {
    const others = services.length > 0 ? ` Services that do: ${services.join(", ")}.` : "";
    return service && services.length > 0
      ? `There are no logs from service "${service}" for what you asked.${others}`
      : "There are no logs at all for what you asked. They may have been removed or may start later, so this doesn't show that nothing happened.";
  }
  const checks = `${count(hiddenChecks, "passed health check")} ${hiddenChecks === 1 ? "is" : "are"} hidden.`;
  const period = searched.from ? `, from ${searched.from} to ${searched.to}` : "";
  return [
    total === 0
      ? `No matching lines. Searched ${count(searched.lines, "line")}${period}.`
      : lines.length < total
        ? `Cut: only the last ${lines.length} of ${total} lines. Filter more, or set "to" to the first time shown to see the ones before.`
        : `${count(total, "line")}.`,
    ...(hiddenChecks > 0 ? [checks] : []),
  ].join(" ");
}

function shortResult({ lines, total, searched }: LogMatches): string {
  if (searched.lines === 0) return "no logs there";
  return lines.length < total ? `last ${lines.length} of ${total} lines` : count(total, "line");
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
