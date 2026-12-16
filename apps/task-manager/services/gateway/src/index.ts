import {
  createLogger,
  createServiceClient,
  envInt,
  requireEnv,
  requireSecret,
  startServer,
} from "@task-manager/shared";
import { createApp } from "./app.js";

const log = createLogger("gateway");

const app = createApp({
  log,
  webOrigin: requireEnv("WEB_ORIGIN"),
  jwtSecret: requireSecret("JWT_SECRET"),
  secureCookies: process.env.NODE_ENV === "production",
  upstreams: {
    users: createServiceClient({ service: "users", baseUrl: requireEnv("USERS_URL") }),
    tasks: createServiceClient({ service: "tasks", baseUrl: requireEnv("TASKS_URL") }),
    notify: createServiceClient({ service: "notify", baseUrl: requireEnv("NOTIFY_URL") }),
  },
});

startServer(app, envInt("PORT", 8080), log);
