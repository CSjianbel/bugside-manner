import { z } from "zod";

export type ToolResult = {
  /** What the agent reads. */
  text: string;
  /** What the engineer sees in the case steps. */
  step: string;
};

/** Something the agent can do. All of them only read. */
export type AgentTool = {
  name: string;
  description: string;
  input: z.ZodRawShape;
  /** Checks the input, then does the work. Throws an error the agent can act on. */
  run(input: unknown): Promise<ToolResult>;
};

export function defineTool<Shape extends z.ZodRawShape>(tool: {
  name: string;
  description: string;
  input: Shape;
  run(input: z.infer<z.ZodObject<Shape>>): Promise<ToolResult>;
}): AgentTool {
  const input = z.object(tool.input);
  return { ...tool, run: async (raw) => tool.run(input.parse(raw)) };
}
