import { z } from "zod";
import type { Source } from "../../contracts.js";
import type { Sighting } from "../../cases/investigator.js";

/**
 * The most characters one result can have. The Agent SDK swaps anything over
 * 50,000 for a preview and a file the agent can't open, and also has a limit in
 * tokens.
 */
export const MAX_RESULT_LENGTH = 30_000;
/** For the lines or rows in one result. The rest is for saying what was left out. */
export const MAX_SHOWN_LENGTH = MAX_RESULT_LENGTH - 5_000;

export type ToolResult = {
  /** What the agent reads. */
  text: string;
  /** What the engineer sees in the case steps. */
  step: string;
  /** Leave it out for a tool whose results a report can't cite by request or query. */
  sighting?: Sighting;
};

/** Something the agent can do. All of them only read. */
export type AgentTool = {
  name: string;
  /** Where it looks. Saved with each of its steps, also when it fails. */
  source: Source;
  description: string;
  input: z.ZodRawShape;
  /** Checks the input, then does the work. Throws an error the agent can act on. */
  run(input: unknown): Promise<ToolResult>;
};

/**
 * Make every tool with this, so its input is checked and its result is limited.
 * A tool that can say what it left out should still cut its own result
 * first, and leave room for saying so.
 */
export function defineTool<Shape extends z.ZodRawShape>(tool: {
  name: string;
  source: Source;
  description: string;
  input: Shape;
  run(input: z.infer<z.ZodObject<Shape>>): Promise<ToolResult>;
}): AgentTool {
  const input = z.object(tool.input);
  return {
    ...tool,
    async run(raw) {
      try {
        const result = await tool.run(input.parse(raw));
        return { ...result, text: limit(result.text) };
      } catch (err) {
        // The agent reads the message of an error too.
        if (!(err instanceof Error) || err.message.length <= MAX_RESULT_LENGTH) throw err;
        throw new Error(limit(err.message), { cause: err });
      }
    },
  };
}

/** "1 row", "2 rows". */
export const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** Cuts a text that is too long, at a line break if it can, and says so. */
function limit(text: string): string {
  if (text.length <= MAX_RESULT_LENGTH) return text;
  const note = `\n[Cut: this is only the start of ${text.length} characters. Ask for something narrower.]`;
  const room = MAX_RESULT_LENGTH - note.length;
  const lineBreak = text.lastIndexOf("\n", room);
  // One very long line would leave almost nothing, so that is cut in the middle.
  return text.slice(0, lineBreak > room / 2 ? lineBreak : room) + note;
}
