import { createLogger, envInt, requireEnv, requireSecret, startServer } from "@task-manager/shared";
import { createApp } from "./app.js";
import { createPrisma } from "./db.js";

const log = createLogger("users");
const prisma = createPrisma(requireEnv("DATABASE_URL"));

const app = createApp({
  log,
  checkDb: async () => {
    await prisma.$queryRaw`SELECT 1`;
  },
  prisma,
  jwtSecret: requireSecret("JWT_SECRET"),
});

startServer(app, envInt("PORT", 8080), log, () => prisma.$disconnect());
