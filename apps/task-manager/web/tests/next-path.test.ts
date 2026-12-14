/**
 * Public surface under test: `lib/session/next-path.ts`
 *
 *   safeNextPath(next: string | null | undefined): string
 *
 * Returns `next` if it is a path inside this app, otherwise "/teams".
 */
import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/session/next-path";

describe("safeNextPath", () => {
  it.each(["/teams", "/teams/abc123", "/teams/abc123?mine=true&task=42"])("keeps %s", (path) => {
    expect(safeNextPath(path)).toBe(path);
  });

  it.each([null, undefined, ""])("defaults to /teams for %j", (value) => {
    expect(safeNextPath(value)).toBe("/teams");
  });

  it.each([
    "https://evil.test",
    "https://evil.test/teams",
    "http:/evil.test",
    "//evil.test",
    "///evil.test",
    "/\\evil.test",
    "\\\\evil.test",
    "\\/evil.test",
    // Browsers drop tabs and newlines and trim spaces before parsing a URL.
    "/\t/evil.test",
    "/\n/evil.test",
    " //evil.test",
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html,hi",
    "evil.test/teams",
    "teams",
  ])("rejects %j", (value) => {
    expect(safeNextPath(value)).toBe("/teams");
  });
});
