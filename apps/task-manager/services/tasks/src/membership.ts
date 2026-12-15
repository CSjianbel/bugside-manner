import {
  HttpError,
  ServiceCallError,
  type ServiceClient,
  type TeamMemberResponse,
} from "@task-manager/shared";

/** The one 404, so a hidden task looks exactly like one that doesn't exist. */
export function notFound() {
  return new HttpError(404, "NOT_FOUND", "Not found");
}

/**
 * Asks users whether `userId` is in the team, and returns the membership.
 * A non-member gets 404, never 403, so nothing reveals that the team or its
 * tasks exist. Any other failure is rethrown and becomes a 502.
 * Both IDs go into the URL, so callers must pass validated UUIDs.
 */
export async function requireMember(
  users: ServiceClient,
  teamId: string,
  userId: string,
): Promise<TeamMemberResponse> {
  try {
    return await users.get<TeamMemberResponse>(`/teams/${teamId}/members/${userId}`);
  } catch (err) {
    if (err instanceof ServiceCallError && err.status === 404) {
      throw notFound();
    }
    throw err;
  }
}
