import { ServiceCallError } from "./errors.js";
import { getContext, REQUEST_ID_HEADER, USER_ID_HEADER } from "./request-context.js";

export type ServiceClientOptions = {
  /** Name used in errors and logs, e.g. "users". */
  service: string;
  baseUrl: string;
  timeoutMs?: number;
  /** Injectable for tests. Defaults to the global fetch. */
  fetch?: typeof fetch;
};

export type ServiceClient = {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
  patch<T>(path: string, body?: unknown): Promise<T>;
  delete<T>(path: string): Promise<T>;
};

/**
 * HTTP client for calling another service. It adds the current request ID and
 * user ID from the request context, so a request can be traced through every
 * service without handlers passing IDs along.
 */
export function createServiceClient(options: ServiceClientOptions): ServiceClient {
  const { service, baseUrl, timeoutMs = 5000 } = options;
  const doFetch = options.fetch ?? fetch;

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const ctx = getContext();
    const headers: Record<string, string> = { accept: "application/json" };
    if (ctx?.requestId) headers[REQUEST_ID_HEADER] = ctx.requestId;
    if (ctx?.userId) headers[USER_ID_HEADER] = ctx.userId;
    if (body !== undefined) headers["content-type"] = "application/json";

    let res: Response;
    try {
      res = await doFetch(new URL(path, baseUrl), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (cause) {
      throw new ServiceCallError(service, method, path, undefined, undefined, { cause });
    }

    const text = await res.text();
    const parsed: unknown = text ? safeJson(text) : undefined;
    if (!res.ok) throw new ServiceCallError(service, method, path, res.status, parsed);
    return parsed as T;
  }

  return {
    get: (path) => request("GET", path),
    post: (path, body) => request("POST", path, body),
    patch: (path, body) => request("PATCH", path, body),
    delete: (path) => request("DELETE", path),
  };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
