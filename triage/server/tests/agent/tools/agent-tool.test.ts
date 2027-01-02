import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineTool } from "../../../src/agent/tools/agent-tool.js";

/** A made-up tool that answers with whatever it is given, and knows nothing about limits. */
const echo = defineTool({
  name: "echo",
  source: "code",
  description: "Repeats a text.",
  input: { text: z.string() },
  run: async ({ text }) => ({ text, step: "Repeated a text" }),
});

describe("every agent tool", () => {
  it("cuts a result that is too long at a line break, and ends by saying so", async () => {
    const line = "a line of thirty characters...";
    const { text, step } = await echo.run({ text: `${line}\n`.repeat(2_000) });

    expect(text.length).toBeLessThanOrEqual(30_000);
    expect(text.length).toBeGreaterThan(29_000);
    const lines = text.split("\n");
    expect(lines.pop()).toMatch(/^\[Cut: .* of 62000 characters.*\]$/);
    expect(new Set(lines)).toEqual(new Set([line]));
    expect(step).toBe("Repeated a text");
  });

  it("leaves a result that just fits as it is", async () => {
    const text = "x".repeat(30_000);

    expect((await echo.run({ text })).text).toBe(text);
  });

  it("cuts a single line that is too long", async () => {
    const { text } = await echo.run({ text: "x".repeat(60_000) });

    expect(text.length).toBeLessThanOrEqual(30_000);
    expect(text).toMatch(/^x{29000,}\n\[Cut: .* of 60000 characters.*\]$/);
  });

  it("keeps the start of a very long line, instead of only the short lines before it", async () => {
    const { text } = await echo.run({ text: `1 row\n${"x".repeat(60_000)}` });

    expect(text.length).toBeLessThanOrEqual(30_000);
    expect(text).toMatch(/^1 row\nx{29000,}\n\[Cut: .*\]$/);
  });

  it("cuts an error that is too long, because the agent reads that too", async () => {
    const failing = defineTool({
      name: "failing",
      source: "code",
      description: "Always fails.",
      input: {},
      run: () => Promise.reject(new Error("no such table\n".repeat(5_000))),
    });

    const error = await failing.run({}).catch((err: Error) => err);

    const { message } = error as Error;
    expect(message.length).toBeLessThanOrEqual(30_000);
    expect(message).toMatch(/^no such table\n[^]*\n\[Cut: .* of 70000 characters.*\]$/);
  });
});
