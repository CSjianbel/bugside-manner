/** The one way the page talks to the triage server. Failures become an `ApiError` safe to show. */
import { CaseView, ErrorResponse, type Ticket } from "@triage/server/contracts";

const BASE_URL = "http://127.0.0.1:4500";

const UNREACHABLE = "The triage server isn't answering. Start it with: npm run dev:triage";
const UNREADABLE = "The triage server sent an unexpected reply. Check its log, then try again.";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request(path: string, init?: RequestInit): Promise<CaseView> {
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(`${BASE_URL}${path}`, init);
  } catch {
    throw new ApiError(UNREACHABLE);
  }
  try {
    body = await response.json();
  } catch {
    throw new ApiError(UNREADABLE, response.status);
  }
  if (!response.ok) {
    const error = ErrorResponse.safeParse(body);
    throw new ApiError(error.success ? error.data.error.message : UNREADABLE, response.status);
  }
  const view = CaseView.safeParse(body);
  if (!view.success) throw new ApiError(UNREADABLE, response.status);
  return view.data;
}

export const openCase = (ticket: Ticket) =>
  request("/api/cases", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(ticket),
  });

export const loadCase = (id: string) => request(`/api/cases/${encodeURIComponent(id)}`);

/** Retries a failed case. If it was already retried, in another tab say, returns it as it is now. */
export async function retryCase(id: string): Promise<CaseView> {
  try {
    return await request(`/api/cases/${encodeURIComponent(id)}/retry`, { method: "POST" });
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) return loadCase(id);
    throw error;
  }
}

type Follower = {
  onChange: (view: CaseView) => void;
  /** False while the connection is down; the browser keeps trying by itself. */
  onConnection: (connected: boolean) => void;
  /** The server refused the stream, so the browser has stopped trying. */
  onLost: () => void;
};

/** Follows a running case until it ends. Returns a function that stops following. */
export function followCase(id: string, { onChange, onConnection, onLost }: Follower): () => void {
  const source = new EventSource(`${BASE_URL}/api/cases/${encodeURIComponent(id)}/events`);
  source.addEventListener("open", () => onConnection(true));
  source.addEventListener("error", () => {
    if (source.readyState === EventSource.CLOSED) onLost();
    else onConnection(false);
  });
  source.addEventListener("message", (event: MessageEvent<string>) => {
    const view = CaseView.parse(JSON.parse(event.data));
    // The server ends the stream here; without this the browser would reconnect.
    if (view.status !== "running") source.close();
    onChange(view);
  });
  return () => source.close();
}

export const describeError = (error: unknown) =>
  error instanceof ApiError ? error.message : UNREADABLE;
