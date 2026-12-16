import {
  createLogger,
  createServiceClient,
  envInt,
  requireEnv,
  startServer,
} from "@task-manager/shared";
import { createApp } from "./app.js";
import { createPrisma } from "./db.js";

const log = createLogger("tasks");
const prisma = createPrisma(requireEnv("DATABASE_URL"));

const app = createApp({
  log,
  checkDb: async () => {
    await prisma.$queryRaw`SELECT 1`;
  },
  prisma,
  users: createServiceClient({ service: "users", baseUrl: requireEnv("USERS_URL") }),
  notify: createServiceClient({ service: "notify", baseUrl: requireEnv("NOTIFY_URL") }),
});

startServer(app, envInt("PORT", 8080), log, () => prisma.$disconnect());
