import { defineConfig } from "prisma/config";

// Containers always set DATABASE_URL. On the host (tests, `migrate dev`) it
// falls back to the throwaway test database: `docker compose --profile test up -d mysql-test`.
const TEST_DB = "mysql://users_svc:users_dev_pw@127.0.0.1:3307";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url: process.env.DATABASE_URL ?? `${TEST_DB}/users_db`,
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL ?? `${TEST_DB}/users_db_shadow`,
  },
});
