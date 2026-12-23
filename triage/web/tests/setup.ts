import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// No test may reach the network, or a triage server running on :4500 would answer it.
globalThis.fetch = (input) =>
  Promise.reject(new TypeError(`Unstubbed request in a test: ${String(input)}`));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
