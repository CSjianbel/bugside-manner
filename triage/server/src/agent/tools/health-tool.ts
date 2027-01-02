import { defineTool, type AgentTool } from "./agent-tool.js";

const MAX_SECONDS = 5;
const MAX_BODY_LENGTH = 1_000;

type Answer = { short: string; full: string };

/** The tool for asking the app whether it is healthy. Only the addresses in the config are asked. */
export function createHealthTool(urls: string[], seconds = MAX_SECONDS): AgentTool {
  return defineTool({
    name: "check_health",
    source: "health",
    description:
      "Asks the app whether it and what it depends on work right now. For an outage in the past, search the logs for that time instead.",
    input: {},
    async run() {
      const answers = await Promise.all(urls.map((url) => ask(url, seconds)));
      const now = new Date().toISOString();
      return {
        text: [
          `Health now, at ${now}. It may have been different when the client had the problem.`,
          ...answers.map(({ full }, i) => `${urls[i]}: ${full}`),
        ].join("\n"),
        step: `Checked the app's health: ${answers.map(({ short }, i) => `${urls[i]} ${short}`).join(", ")}`,
      };
    },
  });
}

/** No answer is a finding too, so this never throws. */
async function ask(url: string, seconds: number): Promise<Answer> {
  const signal = AbortSignal.timeout(seconds * 1000);
  try {
    const response = await fetch(url, { signal, redirect: "manual" });
    const status = `${response.status} ${response.statusText}`.trim();
    const body = await readStart(response);
    return { short: String(response.status), full: [status, body].filter(Boolean).join("\n") };
  } catch (err) {
    const { message, cause } = err as Error;
    const reason = signal.aborted
      ? `nothing within ${seconds} seconds`
      : ((cause as Error)?.message ?? message);
    return { short: "no answer", full: `no answer (${reason})` };
  }
}

async function readStart(response: Response): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  try {
    for await (const bytes of response.body ?? []) {
      text += decoder.decode(bytes as Uint8Array, { stream: true });
      // Leaving the loop also ends the request.
      if (text.length > MAX_BODY_LENGTH) return `${text.slice(0, MAX_BODY_LENGTH)} [cut]`;
    }
    return text.trim();
  } catch {
    // The status has arrived, and that says more than the text does.
    return `${text} [the rest didn't arrive]`.trim();
  }
}
