import { expect, it } from "vitest";

// Shows that CI goes red. Reverted in the next commit.
it("fails on purpose", () => {
  const two: number = "two";
  expect(two).toBe(2);
});
