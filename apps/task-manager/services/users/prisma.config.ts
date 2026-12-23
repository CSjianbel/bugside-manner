import { defineConfig } from "prisma/config";

// On the host, `npm run with-test-db` starts a throwaway MySQL and says where it
// is. Containers set DATABASE_URL instead. There is no other fallback, so tests
// and new migrations can't reach a shared database by accident.
const { TEST_DB_HOST, TEST_DB_PORT, DATABASE_URL, SHADOW_DATABASE_URL } = process.env;
const testDb = TEST_DB_HOST && `mysql://users_svc:users_dev_pw@${TEST_DB_HOST}:${TEST_DB_PORT}`;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url: testDb ? `${testDb}/users_db` : DATABASE_URL,
    shadowDatabaseUrl: testDb ? `${testDb}/users_db_shadow` : SHADOW_DATABASE_URL,
  },
});
