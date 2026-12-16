/**
 * z.uuid() accepts uppercase but does not change it. The users service issues
 * lowercase ids, so lowercase every incoming id right after validation. Then stored
 * ids, comparisons, users paths, notify bodies and dedupe keys are all canonical.
 */
export function canonicalIds<T extends object>(value: T, keys: readonly (keyof T)[]): T {
  const copy = { ...value };
  for (const key of keys) {
    const id = copy[key];
    if (typeof id === "string") copy[key] = id.toLowerCase() as T[keyof T];
  }
  return copy;
}
