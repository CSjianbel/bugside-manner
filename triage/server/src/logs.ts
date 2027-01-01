import { spawn } from "node:child_process";
import { once } from "node:events";
import { createReadStream } from "node:fs";
import { stripVTControlCharacters } from "node:util";
import { MAX_SHOWN_LENGTH } from "./agent-tool.js";
import type { LogsConfig } from "./app-config.js";

const MAX_LINES = 100;
const MAX_LINE_LENGTH = 1_000;
/** The most of one line that is held. The rest of it is skipped. */
const MAX_LINE_READ = 250_000;
const MAX_SECONDS = 20;
const TIME = /^\d{4}-\d\d-\d\dT\S+/;

/** From harmless to worst. */
export const LEVELS = ["trace", "debug", "info", "warn", "error", "fatal"] as const;
export type Level = (typeof LEVELS)[number];
const OTHER_NAMES: Record<string, Level> = { warning: "warn", critical: "fatal" };

/** A line has to match everything that is given. */
export type LogFilter = {
  service?: string;
  /** This level or worse. */
  level?: Level;
  user?: string;
  requestId?: string;
  text?: string;
  from?: Date;
  to?: Date;
};

export type LogMatches = {
  /** In time order. Only the last ones, if there are too many. */
  lines: string[];
  /** How many lines matched, also those that aren't in `lines`. */
  total: number;
  /** Health checks that passed and would have matched. */
  hiddenChecks: number;
  /** The lines from the period and service asked for, before the other filters. */
  searched: { lines: number; from?: string; to?: string };
  /** Every service that logged something in the period asked for. */
  services: string[];
};

export type Logs = {
  /** Throws if the logs can't be read, so that never looks like finding nothing. */
  search(filter: LogFilter): Promise<LogMatches>;
};

/** `at` is in milliseconds, and NaN when the time isn't known. */
type Entry = { at: number; service?: string; json?: Record<string, unknown>; text: string };

/** A line, and what the place it was read from knows about it. */
type RawLine = { text: string; time?: string; service?: string };

/** The app's logs, read from where the config says. */
export function openLogs(
  { source, path, fields, healthPaths }: LogsConfig,
  env: NodeJS.ProcessEnv = process.env,
  seconds = MAX_SECONDS,
): Logs {
  const field = (entry: Entry, name: keyof LogsConfig["fields"]) =>
    valueAt(entry.json, fields[name]);

  /** A line without a time or service of its own, as in a stack trace, belongs to the one before. */
  function parse(raw: RawLine, before?: Entry): Entry {
    const text = stripVTControlCharacters(raw.text).replace(/\r$/, "");
    const json = parseObject(text);
    const service = raw.service ?? valueAt(json, fields.service);
    const at = readTime(raw.time ?? (json ? valueAt(json, fields.time) : TIME.exec(text)?.[0]));
    return {
      at: Number.isNaN(at) ? (before?.at ?? NaN) : at,
      service: typeof service === "string" ? service : before?.service,
      json,
      text,
    };
  }

  function matches(entry: Entry, { level, user, requestId, text }: LogFilter) {
    return (
      (!level || severity(field(entry, "level")) >= LEVELS.indexOf(level)) &&
      (!user || String(field(entry, "user")) === user) &&
      (!requestId || String(field(entry, "requestId")) === requestId) &&
      (!text || entry.text.toLowerCase().includes(text.toLowerCase()))
    );
  }

  /** A failed check is a clue, so only a line that is clearly harmless counts. */
  function isPassedCheck(entry: Entry): boolean {
    const path = String(field(entry, "path")).split("?")[0]!;
    const level = severity(field(entry, "level"));
    return healthPaths.includes(path) && level >= 0 && level < LEVELS.indexOf("warn");
  }

  function show({ at, service, json, text }: Entry): string {
    const time = Number.isNaN(at) ? "(no time)" : new Date(at).toISOString();
    const line = [time, service, json ? JSON.stringify(withoutShown(json)) : withoutTime(text)]
      .filter((part) => part !== undefined)
      .join(" ");
    return line.length > MAX_LINE_LENGTH ? `${line.slice(0, MAX_LINE_LENGTH)} [line cut]` : line;
  }

  /** The time and service already start the line. */
  function withoutShown(json: Record<string, unknown>) {
    const { [fields.time]: _time, [fields.service]: _service, ...rest } = json;
    return rest;
  }

  /** Every line, in the order it comes. Ends with an error that says why it can't be read. */
  async function* read(from?: Date, to?: Date): AsyncGenerator<RawLine> {
    const signal = AbortSignal.timeout(seconds * 1000);
    try {
      yield* source === "file" ? readFile(path, signal) : readCompose(path, env, signal, from, to);
    } catch (err) {
      const reason = signal.aborted
        ? `it took more than ${seconds} ${seconds === 1 ? "second" : "seconds"}. Ask for a shorter period.`
        : (err as Error).message;
      throw new Error(`The logs could not be read: ${reason}`, { cause: err });
    }
  }

  return {
    async search(filter) {
      const { service, from, to } = filter;
      const last = keepLast(MAX_LINES);
      const services = new Set<string>();
      let [total, hiddenChecks, searched] = [0, 0, 0];
      let [first, latest] = [Infinity, -Infinity];
      let entry: Entry | undefined;

      for await (const raw of read(from, to)) {
        entry = parse(raw, entry);
        // An unknown time is never inside a period.
        if (from && !(entry.at >= from.getTime())) continue;
        // Times are shown to the millisecond, so the whole millisecond counts.
        if (to && !(Math.floor(entry.at) <= to.getTime())) continue;
        if (entry.service) services.add(entry.service);
        if (service && entry.service?.toLowerCase() !== service.toLowerCase()) continue;
        searched++;
        if (entry.at < first) first = entry.at;
        if (entry.at > latest) latest = entry.at;

        if (!matches(entry, filter)) continue;
        // Whoever asks for one request wants all of it.
        if (!filter.requestId && isPassedCheck(entry)) {
          hiddenChecks++;
          continue;
        }
        total++;
        last.add(entry.at, show(entry));
      }
      return {
        lines: last.lines(),
        total,
        hiddenChecks,
        searched: {
          lines: searched,
          ...(latest >= first && {
            from: new Date(first).toISOString(),
            to: new Date(latest).toISOString(),
          }),
        },
        services: [...services].sort(),
      };
    },
  };
}

async function* readFile(path: string, signal: AbortSignal): AsyncGenerator<RawLine> {
  const stream = createReadStream(path, { encoding: "utf8", signal });
  for await (const text of splitLines(stream)) yield { text };
}

/**
 * What the containers of a Compose project wrote. Nothing that is searched for
 * is passed to Docker, only the period, which we write ourselves.
 */
async function* readCompose(
  path: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
  from?: Date,
  to?: Date,
): AsyncGenerator<RawLine> {
  const args = ["compose", "--file", path, "logs", "--no-color", "--timestamps"];
  if (from) args.push("--since", from.toISOString());
  // Docker leaves out the exact end, so ask for a little more.
  if (to) args.push("--until", new Date(to.getTime() + 1_000).toISOString());
  const docker = spawn("docker", args, { env, signal, stdio: ["ignore", "pipe", "pipe"] });
  const closed = once(docker, "close");
  // It is awaited below, after the output. Until then a failure isn't unhandled.
  closed.catch(() => {});
  // Without a listener, a second error would end the whole server.
  docker.on("error", () => {});
  let errors = "";
  docker.stderr.setEncoding("utf8").on("data", (text: string) => {
    errors = (errors + text).slice(-MAX_LINE_LENGTH);
  });
  try {
    for await (const line of splitLines(docker.stdout.setEncoding("utf8"))) {
      // "shop-1  | 2026-03-01T10:00:00.123456789Z text"
      const [, container, time, text] = /^(\S+) +\| (\S+Z) ?(.*)$/s.exec(line) ?? [];
      if (text === undefined) yield { text: line };
      else yield { text, time, service: container!.replace(/-\d+$/, "") };
    }
    const [code] = (await closed) as [number | null];
    if (code !== 0) throw new Error(errors.trim() || `docker ended with code ${code}`);
  } finally {
    docker.kill();
  }
}

/** Like `readline`, but a line that never ends can't fill the memory. */
async function* splitLines(stream: AsyncIterable<string>): AsyncGenerator<string> {
  let rest = "";
  for await (const chunk of stream) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop()!.slice(0, MAX_LINE_READ);
    yield* lines;
  }
  if (rest) yield rest;
}

/** Holds the latest lines without holding all of them, because logs don't arrive in time order. */
function keepLast(max: number) {
  let kept: { at: number; line: string }[] = [];
  function tidy() {
    // Lines without a time come first. Equal times keep the order they were read in.
    kept = kept.sort((a, b) => (a.at || 0) - (b.at || 0)).slice(-max);
  }
  return {
    add(at: number, line: string) {
      kept.push({ at, line });
      if (kept.length >= max * 2) tidy();
    },
    /** As many of the last lines as fit in one result. */
    lines(): string[] {
      tidy();
      const lines = kept.map(({ line }) => line);
      let length = 0;
      const tooFar = lines.findLastIndex((line) => (length += line.length + 1) > MAX_SHOWN_LENGTH);
      return lines.slice(tooFar + 1);
    },
  };
}

function parseObject(text: string): Record<string, unknown> | undefined {
  if (!text.startsWith("{")) return undefined;
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/**
 * Milliseconds, or NaN. Keeps what Docker writes after the milliseconds, because
 * one request can pass through several services in less than that. A number is taken as milliseconds, which is what loggers write. */
function readTime(value: unknown): number {
  const text = String(value);
  const smaller = Number(`0.${/\.\d{3}(\d+)/.exec(text)?.[1] ?? 0}`);
  const at = typeof value === "number" ? value : Date.parse(text) + smaller;
  return Math.abs(at) <= 8.64e15 ? at : NaN;
}

/** A plain line often starts with its time, which is already shown. */
const withoutTime = (text: string) =>
  text.replace(/^\d{4}-\d\d-\d\dT\S+ /, (time) =>
    Number.isNaN(Date.parse(time.trim())) ? time : "",
  );

function valueAt(json: unknown, path: string): unknown {
  return path.split(".").reduce((value, key) => (value as Record<string, unknown>)?.[key], json);
}

/** The place in LEVELS, or -1 if there is no level we know. Pino writes 10 for trace to 60 for fatal. */
function severity(level: unknown): number {
  if (typeof level === "number") return Math.min(Math.floor(level / 10), LEVELS.length) - 1;
  const name = String(level).toLowerCase();
  return LEVELS.indexOf(OTHER_NAMES[name] ?? (name as Level));
}
