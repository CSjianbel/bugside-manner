/**
 * "This task may have changed on the server." The bell hears of it first, from
 * a notification; whatever is showing tasks decides whether to fetch again.
 */
type Listener = (taskId: string) => void;

const listeners = new Set<Listener>();

/** Subscribes until the returned function is called. */
export function onTaskChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function announceTaskChanged(taskId: string): void {
  for (const listener of listeners) listener(taskId);
}
