import { defineConfig } from "vitest/config";

// Integration tests use the throwaway test database on 127.0.0.1:3307:
//   docker compose -f apps/task-manager/docker-compose.yml --profile test up -d mysql-test
// Set here, not only in `test.env`, so globalSetup (which runs first) sees it too.
process.env.DATABASE_URL ??= "mysql://notify_svc:notify_dev_pw@127.0.0.1:3307/notify_db";

export default defineConfig({
  test: {
    env: {
      DATABASE_URL: process.env.DATABASE_URL,
    },
    globalSetup: ["./tests/global-setup.ts"],
    // Test files share one database, so run them one at a time.
    fileParallelism: false,
  },
});
