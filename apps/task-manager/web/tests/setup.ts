import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

// No test may reach the network. A request still queued when a test ends would
// otherwise use the real fetch, and a gateway running on :4000 would answer it
// (401, which sends the next test to /login). `unstubAllGlobals` restores this.
globalThis.fetch = (input) =>
  Promise.reject(new TypeError(`Unstubbed request in a test: ${String(input)}`));

beforeEach(() => {
  // Tests expect the documented default unless they stub it.
  delete process.env.NEXT_PUBLIC_API_URL;

  // jsdom has no matchMedia; UI code may ask about reduced motion.
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
