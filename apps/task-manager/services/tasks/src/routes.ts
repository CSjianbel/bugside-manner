import { Router } from "express";
import {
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
import { requireCaller } from "./caller.js";
import type { PrismaClient } from "./db.js";
import { requireMember } from "./membership.js";
import { toTaskResponse } from "./serialize.js";
import { findTaskForCaller } from "./task-access.js";

export type TaskRouteDeps = {
  log: Logger;
  prisma: PrismaClient;
  users: ServiceClient;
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

export function taskRoutes({ log, prisma, users }: TaskRouteDeps): Router {
  const router = Router();

  router.get("/tasks", async (req, res) => {
    const callerId = requireCaller();
    const { teamId, status, assigneeId } = validate(ListTasksQuery, req.query);
    await requireMember(users, teamId, callerId);

    const tasks = await prisma.task.findMany({
      where: { teamId, status, assigneeId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    res.json({ items: tasks.map(toTaskResponse) } satisfies TaskListResponse);
  });

  router.post("/tasks", async (req, res) => {
    const callerId = requireCaller();
    const { teamId, title, description, dueDate } = validate(CreateTaskBody, req.body);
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
    const { id } = validate(IdParams, req.params);
    const { task } = await findTaskForCaller({ prisma, users }, id, callerId);
    res.json(toTaskResponse(task));
  });

  router.patch("/tasks/:id", async (req, res) => {
    const callerId = requireCaller();
    const { id } = validate(IdParams, req.params);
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

  return router;
}
