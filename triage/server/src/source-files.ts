import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";

/** Never part of an app's own source, whatever its config says. */
const ALWAYS_SKIPPED = [".git", "node_modules"];
/** `.env`, `.env.local`, `prod.env`, `prod.env.local`, but not `env.ts`. */
const ENV_FILE = /^\.env|\.env(\.|$)/i;
const MAX_FILE_BYTES = 1_000_000;

export type SourceFiles = Awaited<ReturnType<typeof openSourceFiles>>;

export const isInFolder = (file: string, folder: string) =>
  folder === "." || file.startsWith(`${folder}/`);

/** The lines of a file as they are numbered, without an empty one after the last line break. */
export const linesOf = (text: string) => text.replace(/\n$/, "").split("\n");

/**
 * The files of an app that may be read, and the only way `triage/` reads them.
 *
 * A path is never resolved. It has to equal one that walking the folder found,
 * and the walk doesn't follow links. So `..`, absolute paths, links, `.env`
 * files and exclusions are all refused by one rule, with no path logic to get
 * wrong.
 *
 * `exclude` holds names that are skipped anywhere, or paths from the folder.
 * Case is ignored, as macOS and Windows do.
 */
export async function openSourceFiles(folder: string, exclude: readonly string[] = []) {
  const root = await realpath(folder);
  const skipped = new Set([...ALWAYS_SKIPPED, ...exclude].map((path) => path.toLowerCase()));

  async function walk(parent: string): Promise<string[]> {
    const entries = await readdir(join(root, parent), { withFileTypes: true });
    const found = await Promise.all(
      entries.map(async (entry) => {
        const path = parent ? `${parent}/${entry.name}` : entry.name;
        const isSkipped = [entry.name, path].some((name) => skipped.has(name.toLowerCase()));
        if (isSkipped || ENV_FILE.test(entry.name)) return [];
        if (entry.isDirectory()) return walk(path);
        return entry.isFile() ? [path] : [];
      }),
    );
    return found.flat();
  }

  /** The file's text, or undefined if it is too large or isn't text. */
  async function readText(file: string): Promise<string | undefined> {
    const path = join(root, file);
    if ((await stat(path)).size > MAX_FILE_BYTES) return undefined;
    const text = await readFile(path, "utf8");
    return text.includes("\0") ? undefined : text;
  }

  return {
    root,
    /** Every readable file, as a sorted path from the source folder. */
    list: async () => (await walk("")).sort(),
    readText,
  };
}
