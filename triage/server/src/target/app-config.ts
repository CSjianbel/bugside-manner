import { readFile, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseDocument } from "yaml";
import { z } from "zod";
import { OTHER_AREA } from "../contracts.js";
import { isInFolder, openSourceFiles, type SourceFiles } from "./source-files.js";

const text = z.string("is missing or isn't text").trim().min(1, "is empty");

/** A name, or a path from the source folder. A slash at the end is fine. */
const Path = text.transform((value) => value.replace(/(?<=.)\/$/, ""));

/** Refuses what could never match, because it would quietly expose what it was meant to hide. */
const Exclusion = Path.refine(
  (value) =>
    !/[*?{}]/.test(value) && value.split("/").every((part) => !["", ".", ".."].includes(part)),
  "must be a name, or a path from the source folder, without wildcards",
);

const Service = z.strictObject({
  name: text,
  /** Where its code is, from the source folder. */
  folder: Path,
  description: text,
  /** Names of the services it sends requests to. */
  calls: z.array(text).default([]),
});

const Database = z.strictObject({
  /** The name of the environment variable with the connection URL. The URL holds a password. */
  urlVariable: text.regex(
    /^[A-Za-z_]\w*$/,
    "must be the name of an environment variable, not the URL itself",
  ),
  /** The schemas to describe to the agent. What it can read is up to the login. */
  schemas: z.array(text, "is missing or isn't a list").min(1, "needs at least one schema"),
});
export type DatabaseConfig = z.infer<typeof Database>;

/** Where a JSON log line keeps what is searched for. A dot goes one level deeper: `req.id`. */
const LogFields = z.strictObject({
  time: text.default("time"),
  level: text.default("level"),
  service: text.default("service"),
  requestId: text.default("requestId"),
  user: text.default("userId"),
  path: text.default("path"),
  status: text.default("status"),
});

const Logs = z.strictObject({
  /** One file, or the containers of a Docker Compose project. */
  source: z.enum(["docker compose", "file"]),
  /** The Compose file or the log file, from the config file. */
  path: text,
  fields: LogFields.prefault({}),
  /** Paths that only check the app's health. Checks that passed are hidden. */
  healthPaths: z.array(text).default([]),
});
export type LogsConfig = z.infer<typeof Logs>;

/** What it answers is shown to the agent, and so is the address. */
const HealthUrl = z
  .url({ protocol: /^https?$/, error: "must be an http or https address" })
  .refine((url) => !URL.canParse(url) || !new URL(url).password, "must not hold a password");

const ConfigFile = z.strictObject({
  name: text,
  description: text,
  /** The only folder the agent can read, from the config file. */
  source: text,
  exclude: z.array(Exclusion).default([]),
  services: z.array(Service, "is missing or isn't a list").min(1, "needs at least one service"),
  /** Files worth reading first, from the source folder. */
  docs: z.array(text).default([]),
  /** Leave it out for an app without a database. */
  database: Database.optional(),
  /** Leave it out for an app whose logs can't be read from here. */
  logs: Logs.optional(),
  /** The parts of the app as its clients see them, not as its code is split. Reports name one. */
  areas: z.array(text).default([]),
  /** Addresses that say whether the app is healthy. They are only ever asked with GET. */
  healthUrls: z.array(HealthUrl).default([]),
});

/** What the triage tool knows about the app it investigates. */
export type AppConfig = Omit<z.infer<typeof ConfigFile>, "source" | "exclude"> & {
  files: SourceFiles;
};

type Problem = { path: PropertyKey[]; message: string };

/** Reads and checks a `triage.config.yaml`. Throws an error that names every bad field. */
export async function loadAppConfig(path: string): Promise<AppConfig> {
  const parsed = ConfigFile.safeParse(await readYaml(path));
  if (!parsed.success) throw invalid(path, parsed.error.issues);
  const { source, exclude, ...app } = parsed.data;

  const folder = resolve(dirname(path), source);
  let files: SourceFiles;
  let listed: string[];
  try {
    files = await openSourceFiles(folder, exclude);
    listed = await files.list();
  } catch (err) {
    const message = `can't read the folder ${folder}: ${(err as Error).message}`;
    throw invalid(path, [{ path: ["source"], message }]);
  }
  const problems = findProblems(app, listed);
  const logs = app.logs && { ...app.logs, path: resolve(dirname(path), app.logs.path) };
  // A log file may come later, when the app first runs. A Compose file is part of the app.
  if (logs?.source === "docker compose" && !(await isFile(logs.path))) {
    problems.push({ path: ["logs", "path"], message: `there is no file ${logs.path}` });
  }
  if (problems.length > 0) throw invalid(path, problems);
  return { ...app, logs, files };
}

const isFile = (path: string) =>
  stat(path).then(
    (found) => found.isFile(),
    () => false,
  );

async function readYaml(path: string): Promise<unknown> {
  const yaml = await readFile(path, "utf8").catch((err: Error) => {
    throw new Error(`Could not read the app config ${path}: ${err.message}`);
  });
  const document = parseDocument(yaml);
  const error = document.errors[0];
  if (error) throw new Error(`${path} is not valid YAML: ${error.message}`);
  return document.toJS() ?? {};
}

/** Checks the names that must differ, and the fields that point at a file, a folder or a service. */
function findProblems(
  { services, docs, areas }: Pick<AppConfig, "services" | "docs" | "areas">,
  files: string[],
): Problem[] {
  const names = services.map((service) => service.name);
  const problems: Problem[] = [];
  services.forEach(({ name, folder, calls }, i) => {
    if (names.indexOf(name) !== i) {
      problems.push({ path: ["services", i, "name"], message: `"${name}" is used twice` });
    }
    if (!files.some((file) => isInFolder(file, folder))) {
      const message = `there are no readable files in "${folder}" in the source folder`;
      problems.push({ path: ["services", i, "folder"], message });
    }
    calls.forEach((called, j) => {
      if (names.includes(called)) return;
      problems.push({
        path: ["services", i, "calls", j],
        message: `no service is named "${called}"`,
      });
    });
  });
  docs.forEach((doc, i) => {
    if (files.includes(doc)) return;
    const message = `there is no readable file "${doc}" in the source folder`;
    problems.push({ path: ["docs", i], message });
  });
  const areaNames = areas.map((area) => area.toLowerCase());
  areaNames.forEach((name, i) => {
    if (name === OTHER_AREA) {
      const message = `"${areas[i]}" is always there, so leave it out`;
      problems.push({ path: ["areas", i], message });
    } else if (areaNames.indexOf(name) !== i) {
      problems.push({ path: ["areas", i], message: `"${areas[i]}" is listed twice` });
    }
  });
  return problems;
}

function invalid(path: string, problems: Problem[]): Error {
  const lines = problems.map(({ path: field, message }) =>
    // An unknown field is reported on its parent, and the message names it.
    field.length > 0 ? `- ${z.core.toDotPath(field)}: ${message}` : `- ${message}`,
  );
  return new Error(`${path} is not valid:\n${lines.join("\n")}`);
}
