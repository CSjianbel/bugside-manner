import { z } from "zod";
import type { AppConfig } from "../target/app-config.js";
import { Findings, OTHER_AREA, type Evidence, type Report } from "../contracts.js";
import type { Sighting } from "./investigator.js";
import { linesOf, type SourceFiles } from "../target/source-files.js";

/** What a report is checked against. */
export type ReportTarget = Pick<AppConfig, "areas"> & {
  files: Pick<SourceFiles, "list" | "readText">;
};

/** What the agent must hand in for one app: the area is one the app lists, or isn't asked for. */
export function findingsSchema(areas: readonly string[]) {
  if (areas.length === 0) return Findings.omit({ area: true });
  const { description } = Findings.shape.area;
  return Findings.extend({ area: z.enum([...areas, OTHER_AREA]).describe(description!) });
}

/**
 * Checks the report of one run, so that nothing it cites is taken on trust. It
 * looks up whether the evidence exists. Whether it proves the cause is for the
 * engineer to judge.
 */
export function createReportCheck({ files, areas }: ReportTarget) {
  const requestIds = new Set<string>();
  const queries = new Set<string>();

  async function hasLine(file: string, line: number): Promise<boolean> {
    if (!(await files.list()).includes(file)) return false;
    const text = await files.readText(file);
    return text !== undefined && line <= linesOf(text).length;
  }

  async function isFound(item: Evidence): Promise<boolean> {
    switch (item.kind) {
      case "code":
        // A file that can't be read any more can't be looked up by the engineer either.
        return hasLine(item.file, item.line).catch(() => false);
      case "request":
        return requestIds.has(item.requestId);
      case "query":
        return queries.has(normalize(item.sql));
    }
  }

  return {
    saw({ requestIds: ids = [], query }: Sighting): void {
      for (const id of ids) requestIds.add(id);
      if (query !== undefined) queries.add(normalize(query));
    },

    /** Throws if this isn't a usable report at all. */
    async check(result: unknown): Promise<Report> {
      const parsed = findingsSchema(areas).safeParse(result);
      if (!parsed.success) throw new Error("The investigation ended without a usable report.");
      const findings = parsed.data;
      const evidence = await Promise.all(
        findings.evidence.map(async (item) => ({ ...item, found: await isFound(item) })),
      );
      const unproven = findings.confidence === "confirmed" && !evidence.some(({ found }) => found);
      return {
        ...findings,
        evidence,
        ...(unproven && { confidence: "likely", confidenceLowered: true }),
      };
    },
  };
}

/** Quoted text as a whole, then words, then any other character. Spaces between them fall away. */
const SQL_PARTS = /'(?:\\.|''|[^'\\])*'|"(?:\\.|""|[^"\\])*"|`[^`]*`|\w+|[^\s\w]/gs;

/** The agent may lay out a query differently when it cites it. */
const normalize = (sql: string) => (sql.match(SQL_PARTS) ?? []).join(" ").replace(/[ ;]+$/, "");
