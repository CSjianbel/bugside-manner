import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const service = (name: string) => fileURLToPath(new URL(`../../services/${name}`, import.meta.url));

test.each(["users", "tasks", "notify"])(
  "the %s tests refuse to run without with-test-db, even if DATABASE_URL points somewhere",
  (name) => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: "mysql://someone:secret@127.0.0.1:1/shared_db",
    };
    delete env.TEST_DB_HOST;
    delete env.TEST_DB_PORT;

    const run = spawnSync("npx", ["vitest", "run"], { cwd: service(name), env, encoding: "utf8" });

    expect(run.status).not.toBe(0);
    expect(run.stdout + run.stderr).toContain("npm run with-test-db --");
  },
);
