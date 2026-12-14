import { defineConfig } from "vitest/config";

// These tests need the stack running: `docker compose up` in apps/task-manager.
export default defineConfig({
  test: {
    testTimeout: 30_000,
    fileParallelism: false,
  },
});
