import { defineConfig } from "prisma/config";

// The connection URL lives here instead of schema.prisma (Prisma 7).
// `prisma generate` doesn't connect, so an empty URL is fine for it.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url: process.env.DATABASE_URL ?? "",
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
