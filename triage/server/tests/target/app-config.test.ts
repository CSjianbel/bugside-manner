import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadAppConfig } from "../../src/target/app-config.js";
import { tempDir } from "../helpers.js";

const VALID = `
name: Bookshop
description: Sells books online.
source: code
exclude: [generated]
services:
  - name: shop
    folder: shop
    description: Takes orders.
    calls: [stock]
  - name: stock
    folder: stock
    description: Counts books.
docs: [shop/README.md]
`;

/** Writes a config beside a small app and returns the config's path. */
function configFile(yaml: string): string {
  const dir = tempDir();
  for (const folder of ["shop", "stock"]) {
    mkdirSync(join(dir, "code", folder), { recursive: true });
  }
  writeFileSync(join(dir, "code/shop/README.md"), "# Shop\n");
  writeFileSync(join(dir, "code/stock/count.ts"), "export {};\n");
  writeFileSync(join(dir, "code/.env"), "KEY=1\n");
  const path = join(dir, "triage.config.yaml");
  writeFileSync(path, yaml);
  return path;
}

describe("loading an app's config", () => {
  it("reads the app's name, services and docs", async () => {
    const app = await loadAppConfig(configFile(VALID));

    expect(app).toMatchObject({
      name: "Bookshop",
      description: "Sells books online.",
      docs: ["shop/README.md"],
      services: [{ name: "shop", calls: ["stock"] }, { name: "stock" }],
    });
  });

  it("reads where the database is, without needing its URL yet", async () => {
    const yaml = `${VALID}database: { urlVariable: SHOP_DB, schemas: [shop_db] }`;

    const app = await loadAppConfig(configFile(yaml));

    expect(app.database).toEqual({ urlVariable: "SHOP_DB", schemas: ["shop_db"] });
  });

  it("reads where the logs are, from the config's own folder, and fills in the usual field names", async () => {
    const path = configFile(
      `${VALID}logs: { source: file, path: logs/shop.log, fields: { requestId: req.id } }`,
    );

    const app = await loadAppConfig(path);

    // The app may not have logged anything yet, so the file doesn't have to be there.
    expect(app.logs).toEqual({
      source: "file",
      path: join(dirname(path), "logs/shop.log"),
      fields: {
        time: "time",
        level: "level",
        service: "service",
        requestId: "req.id",
        user: "userId",
        path: "path",
        status: "status",
      },
      healthPaths: [],
    });
  });

  it("reads which addresses show the app's health", async () => {
    const yaml = `${VALID}healthUrls: ["http://127.0.0.1:4000/ready"]`;

    expect((await loadAppConfig(configFile(yaml))).healthUrls).toEqual([
      "http://127.0.0.1:4000/ready",
    ]);
  });

  it("reads the areas of the app, which are optional", async () => {
    const yaml = `${VALID}areas: [Orders, Sign-in]`;

    expect((await loadAppConfig(configFile(yaml))).areas).toEqual(["Orders", "Sign-in"]);
    expect((await loadAppConfig(configFile(VALID))).areas).toEqual([]);
  });

  it("needs neither logs nor health", async () => {
    const app = await loadAppConfig(configFile(VALID));

    expect(app.logs).toBeUndefined();
    expect(app.healthUrls).toEqual([]);
  });

  it.each([
    ["an unknown log source", `${VALID}logs: { source: cloud, path: x }`, "logs.source:"],
    [
      "a Compose file that isn't there",
      `${VALID}logs: { source: docker compose, path: nope.yml }`,
      "logs.path:",
    ],
    ["a health address that isn't one", `${VALID}healthUrls: [localhost]`, "healthUrls[0]:"],
    ["a health address with a password", `${VALID}healthUrls: ["http://a:b@x"]`, "healthUrls[0]:"],
    ["a health address that is a file", `${VALID}healthUrls: ["file:///etc"]`, "healthUrls[0]:"],
    ["an area that is listed twice", `${VALID}areas: [Orders, orders]`, "areas[1]:"],
    ["an area with the name we use for none of them", `${VALID}areas: [Other]`, "areas[0]:"],
    ["a missing field", VALID.replace("name: Bookshop\n", ""), "name:"],
    ["an empty field", VALID.replace("Sells books online.", '""'), "description:"],
    [
      "a field inside a list",
      VALID.replace("description: Takes orders.", ""),
      "services[0].description:",
    ],
    ["an unknown field", `${VALID}\ncolour: red`, "colour"],
    ["a source folder that isn't there", VALID.replace("source: code", "source: nope"), "source:"],
    [
      "a service folder that isn't there",
      VALID.replace("folder: stock", "folder: x"),
      "services[1].folder:",
    ],
    [
      "a service folder outside the source",
      VALID.replace("folder: stock", "folder: ../code/stock"),
      "services[1].folder:",
    ],
    [
      "a call to an unknown service",
      VALID.replace("calls: [stock]", "calls: [bank]"),
      "services[0].calls[0]:",
    ],
    ["a doc that can't be read", VALID.replace("shop/README.md", ".env"), "docs[0]:"],
    [
      "an exclusion that would never match",
      VALID.replace("[generated]", '["**/generated"]'),
      "exclude[0]:",
    ],
    ["two services with one name", VALID.replace("name: stock", "name: shop"), "services[1].name:"],
    [
      "a database URL where the name of its variable should be",
      `${VALID}database: { urlVariable: "mysql://root:pw@db", schemas: [shop_db] }`,
      "database.urlVariable:",
    ],
    [
      "a database without schemas",
      `${VALID}database: { urlVariable: SHOP_DB, schemas: [] }`,
      "database.schemas:",
    ],
    [
      "an exclusion that leaves the source",
      VALID.replace("[generated]", '["../generated"]'),
      "exclude[0]:",
    ],
  ])("names the field when there is %s", async (_what, yaml, field) => {
    const path = configFile(yaml);

    await expect(loadAppConfig(path)).rejects.toThrow(field);
    await expect(loadAppConfig(path)).rejects.toThrow(path);
  });

  it("accepts a folder written with a slash at the end", async () => {
    const yaml = VALID.replace("folder: stock", "folder: stock/").replace("[generated]", "[Shop/]");

    // The exclusion hides shop/ whatever its case, so the fields that need it are named.
    await expect(loadAppConfig(configFile(yaml))).rejects.toThrow(
      /^(?![\s\S]*services\[1\])[\s\S]*services\[0\]\.folder/,
    );
  });

  it("lists every problem at once", async () => {
    const path = configFile("name: Bookshop\n");

    await expect(loadAppConfig(path)).rejects.toThrow(/description:[\s\S]*source:[\s\S]*services:/);
  });

  it("says where the file isn't valid YAML", async () => {
    await expect(loadAppConfig(configFile("name: [Bookshop\n"))).rejects.toThrow(
      /not valid YAML.*line/s,
    );
  });

  it("says when there is no file", async () => {
    await expect(loadAppConfig("/nowhere/triage.config.yaml")).rejects.toThrow(
      "/nowhere/triage.config.yaml",
    );
  });
});
