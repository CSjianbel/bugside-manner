import { Router } from "express";
import {
  CreateTeamBody,
  HttpError,
  type Logger,
  type TeamListResponse,
} from "@task-manager/shared";
import type { PrismaClient } from "../db.js";
import { Prisma } from "../generated/prisma/client.js";
import { requireUserId } from "../require-user.js";
import { toTeamResponse } from "../serializers.js";
import { parseInput } from "../validate.js";

export type TeamRouteDeps = {
  log: Logger;
  prisma: PrismaClient;
};

/** `POST /teams` and `GET /teams`, both scoped to the caller from `x-user-id`. */
export function teamRoutes({ log, prisma }: TeamRouteDeps): Router {
  const router = Router();

  router.post("/teams", async (req, res) => {
    const userId = requireUserId();
    const { name } = parseInput(CreateTeamBody, req.body);

    // A nested create is one transaction: a team never exists without its OWNER.
    const team = await prisma.team
      .create({
        data: { name, createdBy: userId, members: { create: { userId, role: "OWNER" } } },
      })
      .catch((err: unknown) => {
        // P2003: the foreign key on `createdBy` failed, so `x-user-id` names no user.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
          throw new HttpError(401, "UNAUTHENTICATED", "Authentication required");
        }
        throw err;
      });

    log.info({ teamId: team.id, userId }, "team created");
    res.status(201).json(toTeamResponse(team, "OWNER"));
  });

  router.get("/teams", async (_req, res) => {
    const userId = requireUserId();

    // Starting from the caller's memberships gives the filter and `myRole` in one call.
    const memberships = await prisma.teamMember.findMany({
      where: { userId },
      select: { role: true, team: true },
      orderBy: [{ team: { createdAt: "desc" } }, { teamId: "asc" }],
    });

    res.json({
      items: memberships.map(({ team, role }) => toTeamResponse(team, role)),
    } satisfies TeamListResponse);
  });

  return router;
}
