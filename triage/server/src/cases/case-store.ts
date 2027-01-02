import { appendFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { CaseRecord, Report, Step, type CaseView } from "../contracts.js";

const CaseId = z.uuid();

export type CaseStore = ReturnType<typeof createCaseStore>;

/**
 * Cases as plain files, one folder each: `case.json`, `steps.jsonl` and
 * `report.json`. An engineer can read them without the tool.
 */
export function createCaseStore(runsDir: string) {
  const file = (id: string, name: string) => join(runsDir, id, name);

  /** Writes beside the target, then renames, so a reader never sees half a file. */
  async function writeJson(path: string, value: unknown) {
    await writeFile(`${path}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
    await rename(`${path}.tmp`, path);
  }

  return {
    async saveCase(record: CaseRecord): Promise<void> {
      await mkdir(join(runsDir, record.id), { recursive: true });
      // Parsing drops the steps and report, which have their own files.
      await writeJson(file(record.id, "case.json"), CaseRecord.parse(record));
    },

    async appendStep(id: string, step: Step): Promise<void> {
      await appendFile(file(id, "steps.jsonl"), `${JSON.stringify(step)}\n`);
    },

    async saveReport(id: string, report: Report): Promise<void> {
      await writeJson(file(id, "report.json"), report);
    },

    /** Removes the steps and report of an earlier run. */
    async clearRun(id: string): Promise<void> {
      await rm(file(id, "steps.jsonl"), { force: true });
      await rm(file(id, "report.json"), { force: true });
    },

    async load(id: string): Promise<CaseView | undefined> {
      // The ID becomes a folder name, so nothing but a UUID gets that far.
      if (!CaseId.safeParse(id).success) return undefined;
      const record = await readIfExists(file(id, "case.json"));
      if (record === undefined) return undefined;
      const steps = await readIfExists(file(id, "steps.jsonl"));
      const view = {
        ...CaseRecord.parse(JSON.parse(record)),
        steps: (steps ?? "").split("\n").flatMap(parseStep),
      };
      // A report counts only once its case is saved as done.
      if (view.status !== "done") return view;
      const report = await readFile(file(id, "report.json"), "utf8");
      return { ...view, report: Report.parse(JSON.parse(report)) };
    },
  };
}

/** Skips a line cut off by a crash or a full disk, so it can't lock the whole case. */
function parseStep(line: string): Step[] {
  try {
    return [Step.parse(JSON.parse(line))];
  } catch {
    return [];
  }
}

async function readIfExists(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}
