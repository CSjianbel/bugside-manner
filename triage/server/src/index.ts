import { fileURLToPath } from "node:url";
import { pino } from "pino";
import { createApp } from "./app.js";
import { createScriptedInvestigator } from "./scripted-investigator.js";

// Fixed, not configurable: there is no login, so this must never be on a network.
const HOST = "127.0.0.1";
const PORT = 4500;

const log = pino({ base: { service: "triage" }, timestamp: pino.stdTimeFunctions.isoTime });

const app = createApp({
  log,
  investigator: createScriptedInvestigator({ stepMs: 1500 }),
  runsDir: process.env.TRIAGE_RUNS_DIR ?? fileURLToPath(new URL("../../runs", import.meta.url)),
  webOrigins: ["http://localhost:3500", "http://127.0.0.1:3500"],
});

app.listen(PORT, HOST, (err) => {
  if (err) {
    log.fatal({ err }, "could not start");
    process.exit(1);
  }
  log.info({ url: `http://${HOST}:${PORT}` }, "listening");
});
