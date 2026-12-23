import { Router, type RequestHandler } from "express";
import {
  AssignTaskBody,
  CreateTaskBody,
  IdParams,
  ListTasksQuery,
  TaskListResponse,
  TaskResponse,
  UpdateTaskBody,
  type ApiTaskListResponse,
  type ApiTaskResponse,
  type Logger,
  type ServiceClient,
} from "@task-manager/shared";
import { parseUpstream } from "../upstream-errors.js";
import { parseInput } from "../validate.js";

export type TaskRouteDeps = {
  log: Logger;
  tasks: ServiceClient;
  requireSession: RequestHandler[];
};

export function taskRoutes({ log, tasks, requireSession }: TaskRouteDeps): Router {
  const router = Router();

  router.get("/api/tasks", ...requireSession, async (req, res) => {
    // Only validated params are forwarded; unknown keys are dropped.
    const query = parseInput(ListTasksQuery, req.query);
    const params = new URLSearchParams({ teamId: query.teamId });
    if (query.status !== undefined) params.set("status", query.status);
    if (query.assigneeId !== undefined) params.set("assigneeId", query.assigneeId);
    const path = `/tasks?${params.toString()}`;
    const list = parseUpstream(TaskListResponse, await tasks.get(path), {
      service: "tasks",
      method: "GET",
      path,
    });
    res.json(list satisfies ApiTaskListResponse);
  });

  router.post("/api/tasks", ...requireSession, async (req, res) => {
    const input = parseInput(CreateTaskBody, req.body);
    const path = "/tasks";
    const task = parseUpstream(TaskResponse, await tasks.post(path, input), {
      service: "tasks",
      method: "POST",
      path,
    });
    log.info({ taskId: task.id, teamId: task.teamId }, "task created");
    res.status(201).json(task satisfies ApiTaskResponse);
  });

  router.get("/api/tasks/:id", ...requireSession, async (req, res) => {
    const { id } = parseInput(IdParams, req.params);
    const path = `/tasks/${id}`;
    const task = parseUpstream(TaskResponse, await tasks.get(path), {
      service: "tasks",
      method: "GET",
      path,
    });
    res.json(task satisfies ApiTaskResponse);
  });

  router.patch("/api/tasks/:id", ...requireSession, async (req, res) => {
    const { id } = parseInput(IdParams, req.params);
    const input = parseInput(UpdateTaskBody, req.body);
    const path = `/tasks/${id}`;
    const task = parseUpstream(TaskResponse, await tasks.patch(path, input), {
      service: "tasks",
      method: "PATCH",
      path,
    });
    log.info({ taskId: task.id, fields: Object.keys(input) }, "task updated");
    res.json(task satisfies ApiTaskResponse);
  });

  router.delete("/api/tasks/:id", ...requireSession, async (req, res) => {
    const { id } = parseInput(IdParams, req.params);
    await tasks.delete(`/tasks/${id}`);
    log.info({ taskId: id }, "task deleted");
    res.status(204).end();
  });

  router.post("/api/tasks/:id/assign", ...requireSession, async (req, res) => {
    const { id } = parseInput(IdParams, req.params);
    const input = parseInput(AssignTaskBody, req.body);
    const path = `/tasks/${id}/assign`;
    const task = parseUpstream(TaskResponse, await tasks.post(path, input), {
      service: "tasks",
      method: "POST",
      path,
    });
    log.info({ taskId: task.id, assigneeId: task.assigneeId }, "task assigned");
    res.json(task satisfies ApiTaskResponse);
  });

  return router;
}
