/**
 * A tiny signal between the API client and whatever is showing signed-in
 * content. The client announces "the session is gone"; the app shell decides
 * what to do about it. This keeps the client free of routing.
 */
type Listener = () => void;

const listeners = new Set<Listener>();

/** Subscribes until the returned function is called. */
export function onSessionExpired(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function announceSessionExpired(): void {
  for (const listener of listeners) listener();
}
