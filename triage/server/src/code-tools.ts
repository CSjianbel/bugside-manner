import { posix } from "node:path";
import { z } from "zod";
import { defineTool, MAX_RESULT_LENGTH, type AgentTool } from "./agent-tool.js";
import type { AppConfig } from "./app-config.js";
import { isInFolder } from "./source-files.js";

const MAX_LISTED = 400;
const MAX_LINES = 400;
const MAX_MATCHES = 100;
const MAX_LINE_LENGTH = 500;
/** For all lines in one result. The rest is for saying how to see more. */
const MAX_SHOWN_LENGTH = MAX_RESULT_LENGTH - 5_000;

const folderInput = z
  .string()
  .optional()
  .describe("Only look in this folder, as a path from the source folder.");

/** The tools for reading an app's source. Each one says so when it leaves something out. */
export function createCodeTools(app: AppConfig): AgentTool[] {
  async function listFiles(folder = "."): Promise<string[]> {
    const wanted = folder.replace(/\/$/, "");
    const files = (await app.files.list()).filter((file) => isInFolder(file, wanted));
    if (files.length === 0) throw new Error(`There are no readable files in "${folder}".`);
    return files;
  }

  return [
    defineTool({
      name: "app_overview",
      description:
        "Describes the app: what it does, its services and how they connect, docs worth reading, and its files. Start here.",
      input: { folder: folderInput },
      async run({ folder }) {
        const files = await listFiles(folder);
        const about = describeApp(app);
        const room = MAX_SHOWN_LENGTH - about.length;
        return {
          text: [about, "Files:", ...listOrCount(files, room)].join("\n"),
          step: folder ? `Listed the files in ${folder}` : "Looked at how the app is built",
        };
      },
    }),

    defineTool({
      name: "search_code",
      description:
        "Finds every line of source that contains a text, ignoring case. The text is matched literally, not as a pattern.",
      input: { text: z.string().trim().min(1), folder: folderInput },
      async run({ text, folder }) {
        const wanted = text.toLowerCase();
        const matches: string[] = [];
        const notSearched: string[] = [];
        for (const file of await listFiles(folder)) {
          const content = await app.files.readText(file);
          if (content === undefined) notSearched.push(file);
          content?.split("\n").forEach((line, i) => {
            if (line.toLowerCase().includes(wanted)) matches.push(`${file}:${i + 1}: ${cut(line)}`);
          });
        }
        const count = `${matches.length} ${matches.length === 1 ? "match" : "matches"}`;
        const shown = takeFitting(matches, MAX_MATCHES);
        const output = matches.length === 0 ? ["No matches."] : [...shown];
        if (matches.length > shown.length) {
          output.push(
            `[Only the first ${shown.length} of ${count}. Search for something narrower.]`,
          );
        }
        if (notSearched.length > 0) {
          output.push(`[Not searched, too large or not text: ${shortList(notSearched)}]`);
        }
        const where = folder ? ` in ${folder}` : "";
        return {
          text: output.join("\n"),
          step: `Searched the code for "${text}"${where}: ${count}`,
        };
      },
    }),

    defineTool({
      name: "read_file",
      description: `Reads a source file with line numbers, up to ${MAX_LINES} lines at a time.`,
      input: {
        file: z.string().describe("The path exactly as the other tools show it."),
        fromLine: z.number().int().min(1).optional().describe("The first line to read. Default 1."),
      },
      async run({ file, fromLine = 1 }) {
        if (!(await app.files.list()).includes(file)) {
          throw new Error(
            `"${file}" can't be read. Use a path exactly as the other tools show it. Paths outside the source folder, links, .env files and excluded files are always refused.`,
          );
        }
        const content = await app.files.readText(file);
        if (content === undefined) throw new Error(`"${file}" is too large or isn't text.`);

        const lines = content.replace(/\n$/, "").split("\n");
        if (fromLine > lines.length) throw new Error(`"${file}" has only ${lines.length} lines.`);
        const numbered = lines.map((line, i) => `${i + 1}: ${cut(line)}`);
        const shown = takeFitting(numbered.slice(fromLine - 1), MAX_LINES);
        const last = fromLine + shown.length - 1;
        const range =
          shown.length === lines.length
            ? `all ${lines.length} lines`
            : `lines ${fromLine} to ${last} of ${lines.length}`;
        return {
          text: [`${file}, ${range}`, ...shown].join("\n"),
          step: fromLine > 1 ? `Read ${file} from line ${fromLine}` : `Read ${file}`,
        };
      },
    }),
  ];
}

/** The first lines that fit in `room` characters, at most `max` of them. */
function takeFitting(lines: string[], max: number, room = MAX_SHOWN_LENGTH): string[] {
  let length = 0;
  const end = lines.findIndex((line, i) => {
    length += line.length + 1;
    return i >= max || length > room;
  });
  return end === -1 ? lines : lines.slice(0, end);
}

const cut = (line: string) =>
  line.length > MAX_LINE_LENGTH ? `${line.slice(0, MAX_LINE_LENGTH)} [line cut]` : line;

function describeApp({ name, description, services, docs }: AppConfig): string {
  return [
    `${name}: ${description}`,
    "",
    "Services:",
    ...services.map((service) => {
      const calls = service.calls.length > 0 ? ` Calls: ${service.calls.join(", ")}.` : "";
      return `- ${service.name} (in ${service.folder}/): ${service.description}${calls}`;
    }),
    "",
    ...(docs.length > 0 ? ["Worth reading first:", ...docs.map((doc) => `- ${doc}`), ""] : []),
  ].join("\n");
}

/** Every file, or a count for each folder if that would be too long to be useful. */
function listOrCount(files: string[], room: number): string[] {
  if (takeFitting(files, MAX_LISTED, room).length === files.length) return files;
  const counts = new Map<string, number>();
  for (const file of files) {
    const folder = posix.dirname(file);
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  const folders = [...counts].map(([folder, count]) => `${folder}/ (${count} files)`);
  const shown = takeFitting(folders, MAX_LISTED, room);
  const more = folders.length - shown.length;
  return [
    ...shown,
    ...(more > 0 ? [`[${more} more folders not shown.]`] : []),
    "[Too many files to list. Ask for one folder, or search for text.]",
  ];
}

/** Up to ten names, so a folder of images can't drown the results. */
function shortList(names: string[]): string {
  const more = names.length - 10;
  return names.slice(0, 10).join(", ") + (more > 0 ? ` and ${more} more` : "");
}
