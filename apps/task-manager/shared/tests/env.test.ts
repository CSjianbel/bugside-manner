import { afterEach, describe, expect, it } from "vitest";
import { requireSecret } from "../src/env.js";

afterEach(() => {
  delete process.env.TEST_SECRET;
});

describe("requireSecret", () => {
  it("returns a long enough secret", () => {
    process.env.TEST_SECRET = "x".repeat(32);
    expect(requireSecret("TEST_SECRET")).toBe("x".repeat(32));
  });

  it("rejects a secret shorter than the minimum", () => {
    process.env.TEST_SECRET = "short";
    expect(() => requireSecret("TEST_SECRET")).toThrow(/at least 32/);
  });

  it("rejects a missing secret", () => {
    expect(() => requireSecret("TEST_SECRET")).toThrow(/Missing required/);
  });
});
