import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it, onTestFinished } from "vitest";
import { createHealthTool } from "../../../src/agent/tools/health-tool.js";

/** An app that answers every request like this. Returns its address. */
async function appThat(answer: RequestListener): Promise<string> {
  const server = createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/ready`;
}

/** The address of an app that has just stopped. */
async function stoppedApp(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return `http://127.0.0.1:${port}/ready`;
}

const check = (urls: string[], seconds?: number) => createHealthTool(urls, seconds).run({});

it("shows what each address answers, also when that is a failure", async () => {
  const well = await appThat((_req, res) => res.end('{"status":"ready"}'));
  const ill = await appThat((_req, res) => res.writeHead(503).end('{"checks":{"stock":"fail"}}'));

  const { text, step } = await check([well, ill]);

  expect(text).toContain(`${well}: 200 OK\n{"status":"ready"}`);
  expect(text).toContain(`${ill}: 503 Service Unavailable\n{"checks":{"stock":"fail"}}`);
  expect(step).toBe(`Checked the app's health: ${well} 200, ${ill} 503`);
});

it("says that this is the health now, not when the client had the problem", async () => {
  const { text } = await check([await appThat((_req, res) => res.end())]);

  expect(text).toMatch(/^Health now, at 20\S+Z\. It may have been different/);
});

it("reports an app that doesn't answer as a finding, and still checks the others", async () => {
  const stopped = await stoppedApp();
  const silent = await appThat(() => {});
  const well = await appThat((_req, res) => res.end("fine"));

  const { text, step } = await check([stopped, silent, well], 0.3);

  expect(text).toContain(`${stopped}: no answer (connect ECONNREFUSED`);
  expect(text).toContain(`${silent}: no answer (nothing within 0.3 seconds)`);
  expect(text).toContain(`${well}: 200 OK\nfine`);
  expect(step).toContain(`${stopped} no answer`);
});

it("keeps the status of an answer that stops halfway", async () => {
  const stuck = await appThat((_req, res) => void res.writeHead(503).write("database:"));

  const { text, step } = await check([stuck], 0.3);

  expect(text).toContain(`${stuck}: 503 Service Unavailable\ndatabase: [the rest didn't arrive]`);
  expect(step).toContain(`${stuck} 503`);
});

it("doesn't follow a redirect to an address that isn't in the config", async () => {
  let visited = false;
  const other = await appThat((_req, res) => {
    visited = true;
    res.end("private");
  });
  const moved = await appThat((_req, res) => res.writeHead(302, { location: other }).end());

  const { text } = await check([moved]);

  expect(text).toContain(`${moved}: 302 Found`);
  expect(visited).toBe(false);
});

it("reads only the start of a long answer, even one that never ends", async () => {
  const endless = await appThat((_req, res) => {
    const timer = setInterval(() => res.write("x".repeat(1_000)), 1);
    res.on("close", () => clearInterval(timer));
  });

  const { text } = await check([endless], 5);

  expect(text).toMatch(/200 OK\nx{1000} \[cut\]$/);
});
