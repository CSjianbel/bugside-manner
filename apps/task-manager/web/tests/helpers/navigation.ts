/**
 * Stand-in for `next/navigation`. Use it in a test file with:
 *
 *   vi.mock("next/navigation", async () => (await import("./helpers/navigation")).navigationModule);
 *
 * Client components must navigate with `useRouter()` (push or replace).
 */
import { vi } from "vitest";

export const router = {
  push: vi.fn<(href: string) => void>(),
  replace: vi.fn<(href: string) => void>(),
  refresh: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  prefetch: vi.fn(),
};

let pathname = "/";
let searchParams = new URLSearchParams();

export const navigationModule = {
  useRouter: () => router,
  usePathname: () => pathname,
  useSearchParams: () => searchParams,
  useParams: () => ({}),
};

/** Puts the "browser" on a URL and forgets earlier navigations. */
export function visit(href: string) {
  const url = new URL(href, window.location.origin);
  window.history.replaceState(null, "", url);
  pathname = url.pathname;
  searchParams = new URLSearchParams(url.search);
  for (const fn of Object.values(router)) fn.mockClear();
}

/** Every href the app navigated to, by push or replace. */
export function navigations(): string[] {
  return [...router.push.mock.calls, ...router.replace.mock.calls].map(([href]) => href);
}

/** The single destination, parsed. Fails if the app went nowhere or to several places. */
export function destination(): URL {
  const unique = [...new Set(navigations())];
  if (unique.length !== 1) {
    throw new Error(`Expected one destination, got: ${JSON.stringify(unique)}`);
  }
  return new URL(unique[0]!, window.location.origin);
}
