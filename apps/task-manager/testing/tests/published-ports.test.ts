import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

type Port = { host_ip?: string; published?: string };

/** The host ports of each service that has any, as Docker Compose itself reads the files. */
function publishedPorts(...files: string[]) {
  const args = files.flatMap((file) => [
    "-f",
    fileURLToPath(new URL(`../../${file}`, import.meta.url)),
  ]);
  const config = execFileSync("docker", ["compose", ...args, "config", "--format", "json"], {
    encoding: "utf8",
  });
  const { services } = JSON.parse(config) as { services: Record<string, { ports?: Port[] }> };
  return Object.fromEntries(
    Object.entries(services)
      .filter(([, { ports }]) => ports?.length)
      .map(([name, { ports }]) => [name, ports!.map((p) => `${p.host_ip}:${p.published}`)]),
  );
}

const APP_ONLY = { web: ["127.0.0.1:3000"], gateway: ["127.0.0.1:4000"] };

test("the app's own Compose file doesn't publish MySQL", () => {
  expect(publishedPorts("docker-compose.yml")).toEqual(APP_ONLY);
});

test("the triage Compose file publishes MySQL, on loopback only", () => {
  expect(publishedPorts("docker-compose.yml", "docker-compose.triage.yml")).toEqual({
    ...APP_ONLY,
    mysql: ["127.0.0.1:3307"],
  });
});
