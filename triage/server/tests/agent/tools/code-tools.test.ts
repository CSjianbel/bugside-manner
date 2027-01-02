import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createCodeTools } from "../../../src/agent/tools/code-tools.js";
import { openSourceFiles } from "../../../src/target/source-files.js";
import { tempDir, writeFiles } from "../../helpers.js";

const SECRET = "hunter2";

/** A small made-up app on disk, with secrets in and around it. */
async function bookshop(files: Record<string, string> = {}, description = "Sells books online.") {
  const outside = tempDir();
  const root = join(outside, "bookshop");
  writeFiles(root, {
    "shop/src/orders.ts": "import { stock } from './stock';\n\nexport const LIMIT = 10;\n",
    "shop/src/stock.ts": "export const stock = 3;\n",
    "readme.md": "# Bookshop\n",
    ".env": SECRET,
    "shop/.env.local": SECRET,
    "prod.env": SECRET,
    "prod.env.local": SECRET,
    "generated/client.ts": SECRET,
    "node_modules/pkg/index.js": SECRET,
    "../outside.txt": SECRET,
    ...files,
  });
  symlinkSync(join(outside, "outside.txt"), join(root, "link.txt"));
  symlinkSync(outside, join(root, "linked-folder"));
  symlinkSync(join(root, ".env"), join(root, "settings.txt"));

  const tools = createCodeTools({
    name: "Bookshop",
    description,
    services: [
      { name: "shop", folder: "shop", description: "Takes orders.", calls: ["bank"] },
      { name: "bank", folder: "bank", description: "Takes money.", calls: [] },
    ],
    healthUrls: [],
    areas: [],
    docs: ["readme.md"],
    files: await openSourceFiles(root, ["generated"]),
  });
  /** Calls a tool the way the agent does, by name with unchecked input. */
  const call = (name: string, input: object = {}) =>
    tools.find((tool) => tool.name === name)!.run(input);
  return { root, outside, call };
}

describe("app_overview", () => {
  it("describes the app, how its services connect, and its files", async () => {
    const { call } = await bookshop();

    const { text } = await call("app_overview");

    expect(text).toContain("Bookshop: Sells books online.");
    expect(text).toContain("shop (in shop/): Takes orders. Calls: bank.");
    expect(text).toContain("readme.md");
    expect(text).toContain("shop/src/orders.ts");
  });

  it("doesn't mention files that can't be read", async () => {
    const { call } = await bookshop();

    const { text } = await call("app_overview");

    expect(text).not.toMatch(/\.env|generated|node_modules|link|settings|outside/);
  });

  it("counts files by folder when there are too many to list, and can list one folder", async () => {
    const many = Object.fromEntries(
      Array.from({ length: 600 }, (_, i) => [`catalog/book-${i}.ts`, "export {};\n"]),
    );
    const { call } = await bookshop(many);

    const { text } = await call("app_overview");
    expect(text).toContain("catalog/ (600 files)");
    expect(text).not.toContain("book-1.ts");

    const shop = await call("app_overview", { folder: "shop" });
    expect(shop.text).toContain("shop/src/orders.ts");
    expect(shop.text).not.toContain("catalog");
  });

  it("still says how to see more when the folders are too many to list", async () => {
    const many = Object.fromEntries(
      Array.from({ length: 401 }, (_, i) => [`${"deep".repeat(25)}-${i}/a.ts`, ""]),
    );
    const { call } = await bookshop(many, "Sells books. ".repeat(500));

    const { text } = await call("app_overview");

    expect(text.length).toBeLessThanOrEqual(30_000);
    expect(text).toContain("more folders not shown.]");
    expect(text).toMatch(/\[Too many files to list\. .*\]$/);
  });
});

describe("read_file", () => {
  it("returns the lines with their numbers", async () => {
    const { call } = await bookshop();

    const { text, step } = await call("read_file", { file: "shop/src/orders.ts" });

    expect(text).toContain("1: import { stock } from './stock';");
    expect(text).toContain("3: export const LIMIT = 10;");
    expect(text).toContain("all 3 lines");
    expect(step).toBe("Read shop/src/orders.ts");
  });

  it("returns part of a long file and says what is left", async () => {
    const lines = Array.from({ length: 1000 }, (_, i) => `const n${i + 1} = 0;`);
    const { call } = await bookshop({ "long.ts": lines.join("\n") });

    const start = await call("read_file", { file: "long.ts" });
    expect(start.text).toContain("1: const n1 = 0;");
    expect(start.text).not.toContain("n1000 ");
    expect(start.text).toMatch(/lines 1 to \d+ of 1000/);

    const end = await call("read_file", { file: "long.ts", fromLine: 990 });
    expect(end.text).toContain("1000: const n1000 = 0;");
    expect(end.text).toContain("lines 990 to 1000 of 1000");
    expect(end.step).toBe("Read long.ts from line 990");
  });

  it("stops early when the lines are long, and says where", async () => {
    // 100 of these lines, with their numbers, almost fill a result.
    const line = "y".repeat(295);
    const { call } = await bookshop({ "wide.ts": `${line}\n`.repeat(300) });

    const { text } = await call("read_file", { file: "wide.ts" });

    expect(text.length).toBeLessThanOrEqual(30_000);
    expect(text).not.toContain("[Cut: ");
    const last = Number(/lines 1 to (\d+) of 300/.exec(text)![1]);
    expect(text).toContain(`\n${last}: yyy`);
    expect(text).not.toContain(`\n${last + 1}: `);
  });

  it("cuts very long lines and says so", async () => {
    const { call } = await bookshop({ "min.js": "x".repeat(500_000) });

    const { text } = await call("read_file", { file: "min.js" });

    expect(text.length).toBeLessThan(2_000);
    expect(text).toContain("[line cut]");
  });

  it.each([
    ["a parent folder", "../outside.txt"],
    ["a parent folder further in", "shop/../../outside.txt"],
    ["a link to a file outside", "link.txt"],
    ["a file in a linked folder", "linked-folder/outside.txt"],
    ["a link to a .env file inside", "settings.txt"],
    ["a .env file", ".env"],
    ["a .env file in capitals", ".ENV"],
    ["a .env file for one setup", "shop/.env.local"],
    ["a named .env file", "prod.env"],
    ["a named .env file for one setup", "prod.env.local"],
    ["an excluded file", "generated/client.ts"],
    ["an excluded file reached sideways", "shop/../generated/client.ts"],
    ["a dependency", "node_modules/pkg/index.js"],
    ["a folder", "shop"],
    ["a file that isn't there", "nope.ts"],
  ])("refuses %s", async (_what, file) => {
    const { call } = await bookshop();

    await expect(call("read_file", { file })).rejects.toThrow(`"${file}" can't be read`);
  });

  it("refuses absolute paths, even inside the source folder", async () => {
    const { call, root, outside } = await bookshop();

    for (const file of [join(outside, "outside.txt"), join(root, "readme.md"), "/etc/hosts"]) {
      await expect(call("read_file", { file })).rejects.toThrow("can't be read");
    }
  });

  it.each([
    ["isn't text", "logo.png", "\u0089PNG\0\0"],
    ["is too large", "dump.sql", "x".repeat(1_100_000)],
  ])("refuses a file that %s", async (_what, file, content) => {
    const { call } = await bookshop({ [file]: content });

    await expect(call("read_file", { file })).rejects.toThrow("too large or isn't text");
  });

  it("refuses input of the wrong shape", async () => {
    const { call } = await bookshop();

    await expect(call("read_file", { file: "readme.md", fromLine: -1 })).rejects.toThrow(
      "fromLine",
    );
  });
});

describe("search_code", () => {
  it("finds text in any case, with the file and line", async () => {
    const { call } = await bookshop();

    const { text, step } = await call("search_code", { text: "limit" });

    expect(text).toContain("shop/src/orders.ts:3: export const LIMIT = 10;");
    expect(step).toBe('Searched the code for "limit": 1 match');
  });

  it("treats the text literally, not as a pattern", async () => {
    const { call } = await bookshop({ "a.ts": "call(x)\n" });

    expect((await call("search_code", { text: "call(x)" })).text).toContain("a.ts:1:");
    expect((await call("search_code", { text: "c.*l" })).text).toContain("No matches");
  });

  it("can stay inside one folder", async () => {
    const { call } = await bookshop({ "shopping/list.ts": "stock\n" });

    const { text } = await call("search_code", { text: "stock", folder: "shop" });

    expect(text).toContain("shop/src/stock.ts:1:");
    expect(text).not.toContain("shopping");
  });

  it("says a folder has nothing to search, instead of finding no matches", async () => {
    const { call } = await bookshop();

    for (const folder of ["..", "/etc", "generated", "linked-folder", "nope"]) {
      await expect(call("search_code", { text: "a", folder })).rejects.toThrow(
        `no readable files in "${folder}"`,
      );
    }
  });

  it("never finds text in files that can't be read", async () => {
    const { call } = await bookshop();

    expect((await call("search_code", { text: SECRET })).text).toContain("No matches");
  });

  it("caps the results and says there were more", async () => {
    const { call } = await bookshop({ "many.ts": "needle\n".repeat(5_000) });

    const { text, step } = await call("search_code", { text: "needle" });

    expect(text.split("\n").length).toBeLessThan(150);
    expect(text).toContain("5000 matches");
    expect(text).toMatch(/first \d+/);
    expect(step).toContain("5000 matches");
  });

  it("stops early when the matches are long, and still says there were more", async () => {
    // 100 of these matches, with their file and line, almost fill a result.
    const { call } = await bookshop({ "wide.ts": `needle ${"y".repeat(280)}\n`.repeat(300) });

    const { text } = await call("search_code", { text: "needle" });

    expect(text.length).toBeLessThanOrEqual(30_000);
    expect(text).toMatch(/\[Only the first \d+ of 300 matches\. .*\]$/);
  });

  it("says which files were too large to search", async () => {
    const { call } = await bookshop({ "dump.sql": "x".repeat(1_100_000) });

    expect((await call("search_code", { text: "zebra" })).text).toContain(
      "Not searched, too large or not text: dump.sql",
    );
  });
});
