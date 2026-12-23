import { execSync } from "node:child_process";
import type { TestProject } from "vitest/node";

/**
 * Vitest global setup for a service that owns a schema: applies the service's
 * migrations once, before its tests. The address comes from the service's
 * prisma.config.ts.
 */
export default function setup(project: TestProject) {
  if (!process.env.TEST_DB_HOST || !process.env.TEST_DB_PORT) {
    throw new Error(
      "These tests need a database of their own. Run them from the repo root through with-test-db:\n" +
        `  npm run with-test-db -- npm test -w @task-manager/${project.config.root.split("/").at(-1)}`,
    );
  }
  execSync("npx prisma migrate deploy", { cwd: project.config.root, stdio: "inherit" });
}
