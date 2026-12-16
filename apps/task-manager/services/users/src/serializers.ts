import type {
  TeamMemberResponse,
  TeamResponse,
  TeamRole,
  UserResponse,
} from "@task-manager/shared";

type UserFields = { id: string; email: string; name: string; createdAt: Date };
type TeamFields = { id: string; name: string; createdBy: string; createdAt: Date };

/** A team as the caller sees it; `myRole` comes from the caller's membership. */
export function toTeamResponse(team: TeamFields, myRole: TeamRole): TeamResponse {
  return {
    id: team.id,
    name: team.name,
    createdBy: team.createdBy,
    createdAt: team.createdAt.toISOString(),
    myRole,
  };
}

/** The Prisma `select` for a member with the user's name and email; it never loads `passwordHash`. */
export const memberSelect = {
  teamId: true,
  userId: true,
  role: true,
  joinedAt: true,
  user: { select: { name: true, email: true } },
} as const;

type MemberFields = {
  teamId: string;
  userId: string;
  role: TeamRole;
  joinedAt: Date;
  user: { name: string; email: string };
};

/** A team member as an explicit allowlist, with the user's name and email. */
export function toMemberResponse(member: MemberFields): TeamMemberResponse {
  return {
    teamId: member.teamId,
    userId: member.userId,
    name: member.user.name,
    email: member.user.email,
    role: member.role,
    joinedAt: member.joinedAt.toISOString(),
  };
}

/** The Prisma `select` for reads that end in a response: it never loads `passwordHash`. */
export const userSelect = { id: true, email: true, name: true, createdAt: true } as const;

/**
 * Copies fields one by one (an allowlist), so `passwordHash`, or any column
 * added later, can't reach a response by accident.
 */
export function toUserResponse(user: UserFields): UserResponse {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt.toISOString(),
  };
}
