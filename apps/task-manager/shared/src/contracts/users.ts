/** Users service contracts (internal, reached only through the gateway or other services). */
import { z } from "zod";
import { Email, Id, listOf, Timestamp } from "./common.js";

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

export const UserName = z.string().trim().min(1, "Enter your name").max(100);

/** bcrypt only uses the first 72 bytes, so longer passwords are rejected rather than truncated. */
export const Password = z
  .string()
  .min(8, "Use at least 8 characters")
  .refine((s) => new TextEncoder().encode(s).length <= 72, "Use at most 72 bytes");

/** A user as returned by any endpoint. Never contains `passwordHash`. */
export const UserResponse = z.strictObject({
  id: Id,
  email: z.email(),
  name: z.string(),
  createdAt: Timestamp,
});
export type UserResponse = z.infer<typeof UserResponse>;

export const RegisterBody = z.object({
  email: Email,
  name: UserName,
  password: Password,
});
export type RegisterBody = z.input<typeof RegisterBody>;
export type RegisterBodyParsed = z.output<typeof RegisterBody>;

export const LoginBody = z.object({
  email: Email,
  // No length rules on login beyond "present": a too-short or too-long password
  // simply fails as INVALID_CREDENTIALS, which reveals nothing.
  password: z.string().min(1, "Enter your password").max(1000),
});
export type LoginBody = z.input<typeof LoginBody>;
export type LoginBodyParsed = z.output<typeof LoginBody>;

/**
 * users `POST /auth/register` (201) and `POST /auth/login` (200).
 * `token` is an HS256 JWT, `sub` = user id, 7-day expiry. Only the gateway sees it.
 */
export const AuthServiceResponse = z.object({
  user: UserResponse,
  token: z.string().min(1),
});
export type AuthServiceResponse = z.infer<typeof AuthServiceResponse>;

/** users `GET /users?ids=a,b,c`: comma-separated, 1 to 100 distinct UUIDs. */
export const BatchUsersQuery = z.object({
  ids: z
    .string()
    .transform((s) => [...new Set(s.split(",").map((id) => id.trim()))])
    .pipe(z.array(Id).min(1).max(100)),
});
export type BatchUsersQuery = z.input<typeof BatchUsersQuery>;
export type BatchUsersQueryParsed = z.output<typeof BatchUsersQuery>;

/** Unknown ids are left out; order is not guaranteed. */
export const UserListResponse = listOf(UserResponse);
export type UserListResponse = z.infer<typeof UserListResponse>;

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

export const TeamRole = z.enum(["OWNER", "MEMBER"]);
export type TeamRole = z.infer<typeof TeamRole>;

export const TeamName = z.string().trim().min(1, "Enter a team name").max(100);

export const CreateTeamBody = z.object({ name: TeamName });
export type CreateTeamBody = z.input<typeof CreateTeamBody>;

/** A team as seen by the caller. `myRole` is the caller's role in it. */
export const TeamResponse = z.object({
  id: Id,
  name: z.string(),
  createdBy: Id,
  createdAt: Timestamp,
  myRole: TeamRole,
});
export type TeamResponse = z.infer<typeof TeamResponse>;

/** Newest first (`createdAt` desc). Only teams the caller belongs to. */
export const TeamListResponse = listOf(TeamResponse);
export type TeamListResponse = z.infer<typeof TeamListResponse>;

export const TeamParams = z.object({ teamId: Id });
export type TeamParams = z.infer<typeof TeamParams>;

export const TeamMemberParams = z.object({ teamId: Id, userId: Id });
export type TeamMemberParams = z.infer<typeof TeamMemberParams>;

/** A member with the user's name and email, so the web can render avatars from initials. */
export const TeamMemberResponse = z.strictObject({
  teamId: Id,
  userId: Id,
  name: z.string(),
  email: z.email(),
  role: TeamRole,
  joinedAt: Timestamp,
});
export type TeamMemberResponse = z.infer<typeof TeamMemberResponse>;

/** Ordered by `joinedAt` ascending (the owner first). */
export const TeamMemberListResponse = listOf(TeamMemberResponse);
export type TeamMemberListResponse = z.infer<typeof TeamMemberListResponse>;

/** Add a member by email. The new member gets role MEMBER. */
export const AddMemberBody = z.object({ email: Email });
export type AddMemberBody = z.input<typeof AddMemberBody>;
