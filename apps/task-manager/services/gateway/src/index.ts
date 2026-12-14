import {
  createLogger,
  createServiceClient,
  envInt,
  requireEnv,
  startServer,
} from "@task-manager/shared";
import { createApp } from "./app.js";

const log = createLogger("gateway");

const app = createApp({
  log,
  webOrigin: requireEnv("WEB_ORIGIN"),
  upstreams: {
    users: createServiceClient({ service: "users", baseUrl: requireEnv("USERS_URL") }),
    tasks: createServiceClient({ service: "tasks", baseUrl: requireEnv("TASKS_URL") }),
    notify: createServiceClient({ service: "notify", baseUrl: requireEnv("NOTIFY_URL") }),
  },
});

startServer(app, envInt("PORT", 8080), log);
