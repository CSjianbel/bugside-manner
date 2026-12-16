import { Router } from "express";
import {
  AddMemberBody,
  HttpError,
  TeamMemberParams,
  TeamParams,
  type Logger,
  type TeamMemberListResponse,
  type ValidationErrorDetails,
} from "@task-manager/shared";
import type { PrismaClient } from "../db.js";
import { Prisma } from "../generated/prisma/client.js";
import { requireUserId } from "../require-user.js";
import { memberSelect, toMemberResponse } from "../serializers.js";
import { parseInput } from "../validate.js";

export type MemberRouteDeps = {
  log: Logger;
  prisma: PrismaClient;
};

/** Team members: list, add by email, and the membership check the tasks service calls. */
export function memberRoutes({ log, prisma }: MemberRouteDeps): Router {
  const router = Router();

  /** One lookup by primary key (teamId, userId), joined to User. */
  const findMember = (teamId: string, userId: string) =>
    prisma.teamMember.findUnique({
      where: { teamId_userId: { teamId, userId } },
      select: memberSelect,
    });

  router.get("/teams/:teamId/members", async (req, res) => {
    const callerId = requireUserId();
    const { teamId } = parseInput(TeamParams, req.params);
    if (!(await findMember(teamId, callerId))) throw teamNotFound();

    const members = await prisma.teamMember.findMany({
      where: { teamId },
      select: memberSelect,
      orderBy: [{ joinedAt: "asc" }, { userId: "asc" }],
    });

    res.json({ items: members.map(toMemberResponse) } satisfies TeamMemberListResponse);
  });

  router.post("/teams/:teamId/members", async (req, res) => {
    const callerId = requireUserId();
    const { teamId } = parseInput(TeamParams, req.params);
    const { email } = parseInput(AddMemberBody, req.body);

    const caller = await findMember(teamId, callerId);
    if (!caller) throw teamNotFound();
    if (caller.role !== "OWNER") {
      throw new HttpError(403, "FORBIDDEN", "Only the team owner can add members");
    }

    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) {
      throw new HttpError(
        404,
        "NOT_FOUND",
        "No user has this email",
        emailDetails("No user has this email"),
      );
    }

    let member;
    try {
      member = await prisma.teamMember.create({
        data: { teamId, userId: user.id, role: "MEMBER" },
        select: memberSelect,
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        const message = "This user is already a member of the team";
        throw new HttpError(409, "CONFLICT", message, emailDetails(message));
      }
      throw err;
    }

    log.info({ teamId, userId: user.id }, "member added");
    res.status(201).json(toMemberResponse(member));
  });

  router.get("/teams/:teamId/members/:userId", async (req, res) => {
    requireUserId();
    const { teamId, userId } = parseInput(TeamMemberParams, req.params);

    const member = await findMember(teamId, userId);
    if (!member) throw new HttpError(404, "NOT_FOUND", "Team member not found");

    res.json(toMemberResponse(member));
  });

  return router;
}

/** Same message for a missing team and for a caller outside it. */
function teamNotFound(): HttpError {
  return new HttpError(404, "NOT_FOUND", "Team not found");
}

function emailDetails(message: string): ValidationErrorDetails {
  return { formErrors: [], fieldErrors: { email: [message] } };
}

/** Prisma's P2002 on the (teamId, userId) primary key. */
function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}
