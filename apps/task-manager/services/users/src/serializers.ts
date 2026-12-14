import type { UserResponse } from "@task-manager/shared";

type UserFields = { id: string; email: string; name: string; createdAt: Date };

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
