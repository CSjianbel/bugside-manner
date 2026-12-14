import { Router } from "express";
import { BatchUsersQuery, HttpError, IdParams, type UserListResponse } from "@task-manager/shared";
import type { PrismaClient } from "../db.js";
import { requireUserId } from "../require-user.js";
import { toUserResponse, userSelect } from "../serializers.js";
import { parseInput } from "../validate.js";

export type UserRouteDeps = {
  prisma: PrismaClient;
};

/** `GET /users/:id` and `GET /users?ids=`. Any authenticated caller may look up any user. */
export function userRoutes({ prisma }: UserRouteDeps): Router {
  const router = Router();

  router.get("/users/:id", async (req, res) => {
    requireUserId();
    const { id } = parseInput(IdParams, req.params);

    const user = await prisma.user.findUnique({ where: { id }, select: userSelect });
    if (!user) throw new HttpError(404, "NOT_FOUND", "User not found");

    res.json(toUserResponse(user));
  });

  router.get("/users", async (req, res) => {
    requireUserId();
    const { ids } = parseInput(BatchUsersQuery, req.query);

    const users = await prisma.user.findMany({
      where: { id: { in: ids } },
      select: userSelect,
    });

    res.json({ items: users.map(toUserResponse) } satisfies UserListResponse);
  });

  return router;
}
