/**
 * A live stand-in for `next/navigation`: `useSearchParams` follows the URL, as
 * in Next, whether the app uses `router.push/replace` or `window.history`.
 *
 *   vi.mock("next/navigation", async () => (await import("./helpers/board-navigation")).navigationModule);
 */
import { useMemo, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

const push = window.history.pushState.bind(window.history);
const replace = window.history.replaceState.bind(window.history);
window.history.pushState = (...args) => {
  push(...args);
  emit();
};
window.history.replaceState = (...args) => {
  replace(...args);
  emit();
};
window.addEventListener("popstate", emit);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const router = {
  push: (href: string) => window.history.pushState(null, "", href),
  replace: (href: string) => window.history.replaceState(null, "", href),
  back: () => window.history.back(),
  forward: () => window.history.forward(),
  refresh: () => {},
  prefetch: () => {},
};

export const navigationModule = {
  useRouter: () => router,
  usePathname: () => useSyncExternalStore(subscribe, () => window.location.pathname),
  useSearchParams: () => {
    const search = useSyncExternalStore(subscribe, () => window.location.search);
    return useMemo(() => new URLSearchParams(search), [search]);
  },
  useParams: () => ({}),
};

export function visit(href: string) {
  window.history.replaceState(null, "", href);
}

export const taskParam = () => new URLSearchParams(window.location.search).get("task");
