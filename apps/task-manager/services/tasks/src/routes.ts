import { Router } from "express";
import {
  AssignTaskBody,
  CreateTaskBody,
  HttpError,
  IdParams,
  ListTasksQuery,
  UpdateTaskBody,
  validationDetails,
  type Logger,
  type ServiceClient,
  type TaskListResponse,
} from "@task-manager/shared";
import type { z } from "zod";
import { assignTask } from "./assign.js";
import { requireCaller } from "./caller.js";
import type { PrismaClient } from "./db.js";
import { canonicalIds } from "./ids.js";
import { requireMember } from "./membership.js";
import { toTaskResponse } from "./serialize.js";
import { findTaskForCaller } from "./task-access.js";

/** Upper bound on one list response; a team board never needs more. */
const MAX_TASKS_PER_LIST = 500;

export type TaskRouteDeps = {
  log: Logger;
  prisma: PrismaClient;
  users: ServiceClient;
  notify: ServiceClient;
};

function validate<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(
      400,
      "VALIDATION_FAILED",
      "Request validation failed",
      validationDetails(result.error),
    );
  }
  return result.data;
}

export function taskRoutes({ log, prisma, users, notify }: TaskRouteDeps): Router {
  const router = Router();

  router.get("/tasks", async (req, res) => {
    const callerId = requireCaller();
    const { teamId, status, assigneeId } = canonicalIds(validate(ListTasksQuery, req.query), [
      "teamId",
      "assigneeId",
    ]);
    await requireMember(users, teamId, callerId);

    const tasks = await prisma.task.findMany({
      where: { teamId, status, assigneeId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: MAX_TASKS_PER_LIST,
    });
    res.json({ items: tasks.map(toTaskResponse) } satisfies TaskListResponse);
  });

  router.post("/tasks", async (req, res) => {
    const callerId = requireCaller();
    const { teamId, title, description, dueDate } = canonicalIds(
      validate(CreateTaskBody, req.body),
      ["teamId"],
    );
    await requireMember(users, teamId, callerId);

    const task = await prisma.task.create({
      data: {
        teamId,
        title,
        description,
        dueDate: dueDate ? new Date(dueDate) : null,
        creatorId: callerId,
      },
    });
    log.info({ taskId: task.id, teamId }, "task created");
    res.status(201).json(toTaskResponse(task));
  });

  router.get("/tasks/:id", async (req, res) => {
    const callerId = requireCaller();
    const { id } = canonicalIds(validate(IdParams, req.params), ["id"]);
    const { task } = await findTaskForCaller({ prisma, users }, id, callerId);
    res.json(toTaskResponse(task));
  });

  router.patch("/tasks/:id", async (req, res) => {
    const callerId = requireCaller();
    const { id } = canonicalIds(validate(IdParams, req.params), ["id"]);
    const { title, description, status, dueDate } = validate(UpdateTaskBody, req.body);
    const { task } = await findTaskForCaller({ prisma, users }, id, callerId);

    // Prisma leaves `undefined` fields alone and writes `null`.
    const updated = await prisma.task.update({
      where: { id },
      data: { title, description, status, dueDate: dueDate && new Date(dueDate) },
    });
    if (updated.status !== task.status) {
      log.info({ taskId: id, from: task.status, to: updated.status }, "task status changed");
    }
    res.json(toTaskResponse(updated));
  });

  router.post("/tasks/:id/assign", async (req, res) => {
    const callerId = requireCaller();
    const { id } = canonicalIds(validate(IdParams, req.params), ["id"]);
    const { assigneeId } = canonicalIds(validate(AssignTaskBody, req.body), ["assigneeId"]);
    const task = await assignTask({ log, prisma, users, notify }, id, callerId, assigneeId);
    res.json(toTaskResponse(task));
  });

  return router;
}
