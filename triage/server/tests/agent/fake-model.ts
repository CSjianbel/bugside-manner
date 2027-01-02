import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { onTestFinished } from "vitest";

type Reply = {
  /** Tool calls the "model" makes, by the tool's full name. */
  calls?: { name: string; input: object }[];
  text?: string;
  /** An HTTP error instead of an answer. */
  status?: number;
  inputTokens?: number;
};

/**
 * Stands in for the Claude API, so tests run the real Agent SDK without a
 * model, a key or any cost. `answer` gets the number of the request, from 1;
 * return undefined to never answer.
 */
export async function fakeModel(answer: (request: number) => Reply | undefined) {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      if (!req.url?.startsWith("/v1/messages")) return void res.writeHead(404).end();
      requests.push(body);
      const reply = answer(requests.length);
      if (!reply) return;
      if (reply.status) {
        res.writeHead(reply.status, { "content-type": "application/json" });
        const error = { type: "error", message: "made-up failure" };
        return void res.end(JSON.stringify({ type: "error", error }));
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const event of toEvents(requests.length, reply)) {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  return { requests, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

/** The Messages API's streaming events for one answer. */
function toEvents(id: number, { calls = [], text, inputTokens = 100 }: Reply) {
  const blocks = [
    ...(text === undefined
      ? []
      : [{ block: { type: "text", text: "" }, delta: { type: "text_delta", text } }]),
    ...calls.map(({ name, input }, i) => ({
      block: { type: "tool_use", id: `toolu_${id}_${i}`, name, input: {} },
      delta: { type: "input_json_delta", partial_json: JSON.stringify(input) },
    })),
  ];
  const message = {
    id: `msg_${id}`,
    type: "message",
    role: "assistant",
    model: "claude-opus-5-6",
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: inputTokens, output_tokens: 1 },
  };
  return [
    { type: "message_start", message },
    ...blocks.flatMap(({ block, delta }, index) => [
      { type: "content_block_start", index, content_block: block },
      { type: "content_block_delta", index, delta },
      { type: "content_block_stop", index },
    ]),
    {
      type: "message_delta",
      delta: { stop_reason: calls.length > 0 ? "tool_use" : "end_turn", stop_sequence: null },
      usage: { output_tokens: 50 },
    },
    { type: "message_stop" },
  ];
}
