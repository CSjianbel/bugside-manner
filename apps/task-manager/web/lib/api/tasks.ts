import {
  ApiAssignTaskBody,
  ApiTaskListResponse,
  ApiTaskResponse,
  ApiTeamMemberListResponse,
  type ApiCreateTaskBody,
  type ApiUpdateTaskBody,
} from "@task-manager/shared/contracts";
import { apiFetch } from "./client";

const taskPath = (id: string) => `/api/tasks/${encodeURIComponent(id)}`;

export const loadTasks = (teamId: string) =>
  apiFetch(`/api/tasks?teamId=${encodeURIComponent(teamId)}`, { schema: ApiTaskListResponse });

export const loadMembers = (teamId: string) =>
  apiFetch(`/api/teams/${encodeURIComponent(teamId)}/members`, {
    schema: ApiTeamMemberListResponse,
  });

export const loadTask = (id: string) => apiFetch(taskPath(id), { schema: ApiTaskResponse });

export const createTask = (body: ApiCreateTaskBody) =>
  apiFetch("/api/tasks", { method: "POST", body, schema: ApiTaskResponse });

export const assignTask = (id: string, body: ApiAssignTaskBody) =>
  apiFetch(`${taskPath(id)}/assign`, {
    method: "POST",
    body: ApiAssignTaskBody.parse(body),
    schema: ApiTaskResponse,
  });

export const deleteTask = (id: string) => apiFetch(taskPath(id), { method: "DELETE" });

export const updateTask = (id: string, body: ApiUpdateTaskBody) =>
  apiFetch(taskPath(id), { method: "PATCH", body, schema: ApiTaskResponse });
