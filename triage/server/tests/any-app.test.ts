import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { loadAppConfig } from "../src/target/app-config.js";
import { openSourceFiles } from "../src/target/source-files.js";

const TRIAGE = fileURLToPath(new URL("../..", import.meta.url));
const APPS = join(TRIAGE, "../apps");

/**
 * What would tie the tool to the apps in this repo: their names and folders,
 * and their services where the code can only mean the service ("x" or /x/ or
 * "the x service"). The names come from the configs, so a new app is covered.
 */
async function appSpecificPatterns(): Promise<RegExp[]> {
  const ownFolders = await readdir(TRIAGE);
  const patterns: RegExp[] = [];
  for (const folder of await readdir(APPS)) {
    const app = await loadAppConfig(join(APPS, folder, "triage.config.yaml"));
    const services = app.services
      .map((service) => service.name)
      .filter((name) => !ownFolders.includes(name))
      .join("|");
    patterns.push(
      new RegExp(`${folder}|${app.name}`, "i"),
      new RegExp(`["'\`/](${services})["'\`/]|\\b(${services}) service`, "i"),
    );
  }
  return patterns;
}

it("names no app in this repo, so it can work on any of them", async () => {
  const patterns = await appSpecificPatterns();
  const files = await openSourceFiles(TRIAGE, [".next", "runs"]);
  const listed = await files.list();
  const found: string[] = [];
  for (const file of listed) {
    const lines = (await readFile(join(TRIAGE, file), "utf8")).split("\n");
    lines.forEach((line, i) => {
      if (patterns.some((pattern) => pattern.test(line))) found.push(`${file}:${i + 1}: ${line}`);
    });
  }

  expect(patterns.length).toBeGreaterThan(0);
  expect(listed).toContain("server/src/agent/agent-investigator.ts");
  expect(found).toEqual([]);
});
