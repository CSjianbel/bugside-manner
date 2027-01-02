import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// No test may reach the network, or a triage server running on :4500 would answer it.
globalThis.fetch = (input) =>
  Promise.reject(new TypeError(`Unstubbed request in a test: ${String(input)}`));

// jsdom has no layout, so nothing ever changes size.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
