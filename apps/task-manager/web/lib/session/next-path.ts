const HOME = "/teams";
/** Only used to resolve relative paths; `.invalid` never names a real host. */
const BASE = "http://app.invalid";

/**
 * Returns `next` if it is a path inside this app, otherwise "/teams". It comes
 * from the address bar, so treat it as hostile: an open redirect after login is
 * a ready-made phishing link.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/")) return HOME;
  // Browsers treat "\" as "/" and silently drop tabs and newlines.
  if ([...next].some((char) => char === "\\" || char < " ")) return HOME;

  const url = new URL(next, BASE);
  // Catches "//host", and dot segments that collapse into it ("/.//host").
  if (url.origin !== BASE || url.pathname.startsWith("//")) return HOME;
  // Returning to an auth screen would strand a user who has just signed in.
  if (/^\/(login|register)\/?$/.test(url.pathname)) return HOME;
  return next;
}

/** The login URL that brings the user back to `from` afterwards. */
export function loginPath(from: string): string {
  return `/login?next=${encodeURIComponent(from)}`;
}
