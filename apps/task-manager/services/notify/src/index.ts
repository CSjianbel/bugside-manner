import { createLogger, envInt, requireEnv, startServer } from "@task-manager/shared";
import { createApp } from "./app.js";
import { createPrisma } from "./db.js";

const log = createLogger("notify");
const prisma = createPrisma(requireEnv("DATABASE_URL"));

const app = createApp({
  log,
  prisma,
  checkDb: async () => {
    await prisma.$queryRaw`SELECT 1`;
  },
});

startServer(app, envInt("PORT", 8080), log, () => prisma.$disconnect());
