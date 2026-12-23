import { fileURLToPath } from "node:url";
import { pino } from "pino";
import { createAgentInvestigator } from "./agent-investigator.js";
import { loadAppConfig, type AppConfig } from "./app-config.js";
import { createApp } from "./app.js";

// Fixed, not configurable: there is no login, so this must never be on a network.
const HOST = "127.0.0.1";
const PORT = 4500;

const log = pino({ base: { service: "triage" }, timestamp: pino.stdTimeFunctions.isoTime });

const target = await loadTarget();

const app = createApp({
  log,
  investigator: createAgentInvestigator({ app: target, log }),
  runsDir: fileURLToPath(new URL("../../runs", import.meta.url)),
  webOrigins: ["http://localhost:3500", "http://127.0.0.1:3500"],
});

app.listen(PORT, HOST, (err) => {
  if (err) {
    log.fatal({ err }, "could not start");
    process.exit(1);
  }
  log.info({ url: `http://${HOST}:${PORT}`, investigates: target.name }, "listening");
});

async function loadTarget(): Promise<AppConfig> {
  const path = process.env.TRIAGE_CONFIG;
  try {
    if (!path) throw new Error("Set TRIAGE_CONFIG to the path of an app's triage.config.yaml.");
    return await loadAppConfig(path);
  } catch (err) {
    // Printed plainly, not logged: whoever starts the server has to read it.
    console.error(`\nThe triage server did not start.\n${(err as Error).message}\n`);
    process.exit(1);
  }
}
