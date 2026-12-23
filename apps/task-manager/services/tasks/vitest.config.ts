import { defineConfig } from "vitest/config";
import prismaConfig from "./prisma.config.js";

export default defineConfig({
  test: {
    env: {
      // The throwaway database that `npm run with-test-db` started.
      DATABASE_URL: prismaConfig.datasource?.url ?? "",
    },
    globalSetup: ["../../testing/src/global-setup.ts"],
    // Test files share one database, so run them one at a time.
    fileParallelism: false,
  },
});
