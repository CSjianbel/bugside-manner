/**
 * Contract-checked fixtures for teams and members. Every object is run through
 * the shared schemas, so a fixture can't drift from `docs/contracts.md`.
 * All data is made up.
 */
import {
  ApiTeamMemberListResponse,
  ApiTeamMemberResponse,
  ApiTeamResponse,
  type TeamRole,
} from "@task-manager/shared/contracts";
import { ada } from "./api";

export const TEAM_ID = "3b9d2c1a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

export const bo = {
  id: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
  email: "bo@example.test",
  name: "Bo Sample",
};

export const cy = {
  id: "5c4d3e2f-1a0b-4c9d-8e7f-6a5b4c3d2e1f",
  email: "cy@example.test",
  name: "Cy Placeholder",
};

type Person = { id: string; email: string; name: string };

export function team(
  id: string,
  name: string,
  myRole: TeamRole = "OWNER",
  createdAt = "2026-12-10T08:00:00.000Z",
) {
  return ApiTeamResponse.parse({ id, name, createdBy: ada.id, createdAt, myRole });
}

export function member(
  person: Person,
  role: TeamRole,
  joinedAt = "2026-12-10T08:00:00.000Z",
  teamId = TEAM_ID,
) {
  return ApiTeamMemberResponse.parse({
    teamId,
    userId: person.id,
    name: person.name,
    email: person.email,
    role,
    joinedAt,
  });
}

export function memberList(...items: ReturnType<typeof member>[]) {
  return ApiTeamMemberListResponse.parse({ items });
}
