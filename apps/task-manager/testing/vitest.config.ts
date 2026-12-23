import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Each test starts a real MySQL. That takes seconds, and longer on a cold
    // machine that has to download the image first.
    testTimeout: 180_000,
    // The tests wait more than they compute, so they run side by side, but not
    // so many that the MySQLs starve each other.
    maxConcurrency: 4,
  },
});
