import { describe, expect, it } from "vitest";
import {
  ApiAuthResponse,
  AssignTaskBody,
  BatchUsersQuery,
  CreateNotificationBody,
  CreateTaskBody,
  ErrorResponse,
  ListNotificationsQuery,
  ListTasksQuery,
  LoginBody,
  NotificationListResponse,
  RegisterBody,
  taskAssignedDedupeKey,
  TaskResponse,
  TeamMemberResponse,
  UpdateTaskBody,
  UserResponse,
  validationDetails,
} from "../src/contracts/index.js";

const userId = "3f1c2b8e-5a4d-4e6f-9b7a-1c2d3e4f5a6b";
const teamId = "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d";
const taskId = "0b1c2d3e-4f5a-4b6c-9d7e-8f9a0b1c2d3e";
const now = "2026-12-15T09:30:00.000Z";

const user = { id: userId, email: "mira.okafor@example.test", name: "Mira Okafor", createdAt: now };

describe("RegisterBody", () => {
  it("trims and lowercases the email", () => {
    const parsed = RegisterBody.parse({
      email: "  Mira.Okafor@Example.TEST ",
      name: " Mira Okafor ",
      password: "correct-horse",
    });
    expect(parsed.email).toBe("mira.okafor@example.test");
    expect(parsed.name).toBe("Mira Okafor");
  });

  it("rejects a bad email, empty name and short password with field errors", () => {
    const result = RegisterBody.safeParse({ email: "not-an-email", name: "  ", password: "short" });
    expect(result.success).toBe(false);
    if (result.success) return;
    const details = validationDetails(result.error);
    expect(Object.keys(details.fieldErrors).sort()).toEqual(["email", "name", "password"]);
  });

  it("rejects passwords over 72 bytes", () => {
    const result = RegisterBody.safeParse({
      email: "a@example.test",
      name: "A",
      password: "é".repeat(40), // 80 bytes
    });
    expect(result.success).toBe(false);
  });
});

describe("LoginBody", () => {
  it("normalizes the email", () => {
    expect(LoginBody.parse({ email: "A@EXAMPLE.TEST", password: "x" }).email).toBe(
      "a@example.test",
    );
  });
});

describe("user responses never carry secrets", () => {
  it("UserResponse rejects passwordHash", () => {
    expect(UserResponse.safeParse(user).success).toBe(true);
    expect(UserResponse.safeParse({ ...user, passwordHash: "$2b$10$fake" }).success).toBe(false);
  });

  it("TeamMemberResponse rejects passwordHash", () => {
    const member = {
      teamId,
      userId,
      name: "Mira Okafor",
      email: "mira.okafor@example.test",
      role: "OWNER",
      joinedAt: now,
    };
    expect(TeamMemberResponse.safeParse(member).success).toBe(true);
    expect(TeamMemberResponse.safeParse({ ...member, passwordHash: "x" }).success).toBe(false);
  });

  it("ApiAuthResponse rejects a token in the browser body", () => {
    expect(ApiAuthResponse.safeParse({ user }).success).toBe(true);
    expect(ApiAuthResponse.safeParse({ user, token: "eyJ.fake.jwt" }).success).toBe(false);
  });
});

describe("tasks", () => {
  it("CreateTaskBody enforces title length and trims", () => {
    expect(CreateTaskBody.parse({ teamId, title: "  Draft rota  " }).title).toBe("Draft rota");
    expect(CreateTaskBody.safeParse({ teamId, title: "   " }).success).toBe(false);
    expect(CreateTaskBody.safeParse({ teamId, title: "x".repeat(201) }).success).toBe(false);
    expect(CreateTaskBody.safeParse({ teamId, title: "x".repeat(200) }).success).toBe(true);
  });

  it("CreateTaskBody stores an empty description as null and checks the due date", () => {
    expect(CreateTaskBody.parse({ teamId, title: "T", description: "  " }).description).toBeNull();
    expect(CreateTaskBody.safeParse({ teamId, title: "T", dueDate: "2026-12-31" }).success).toBe(
      true,
    );
    expect(CreateTaskBody.safeParse({ teamId, title: "T", dueDate: "31/12/2026" }).success).toBe(
      false,
    );
  });

  it("ListTasksQuery requires teamId and a known status", () => {
    expect(ListTasksQuery.safeParse({ teamId, status: "IN_PROGRESS" }).success).toBe(true);
    expect(ListTasksQuery.safeParse({ status: "TODO" }).success).toBe(false);
    expect(ListTasksQuery.safeParse({ teamId, status: "BLOCKED" }).success).toBe(false);
    expect(ListTasksQuery.safeParse({ teamId: "42" }).success).toBe(false);
  });

  it("UpdateTaskBody needs at least one field and cannot change the assignee", () => {
    expect(UpdateTaskBody.safeParse({ status: "DONE" }).success).toBe(true);
    expect(UpdateTaskBody.safeParse({ dueDate: null }).success).toBe(true);
    expect(UpdateTaskBody.safeParse({}).success).toBe(false);
    expect(UpdateTaskBody.safeParse({ assigneeId: userId }).success).toBe(false);
  });

  it("AssignTaskBody accepts a UUID or null", () => {
    expect(AssignTaskBody.safeParse({ assigneeId: userId }).success).toBe(true);
    expect(AssignTaskBody.safeParse({ assigneeId: null }).success).toBe(true);
    expect(AssignTaskBody.safeParse({}).success).toBe(false);
  });

  it("TaskResponse requires ISO timestamps", () => {
    const task = {
      id: taskId,
      teamId,
      title: "Draft rota",
      description: null,
      status: "TODO",
      creatorId: userId,
      assigneeId: null,
      dueDate: null,
      createdAt: now,
      updatedAt: now,
    };
    expect(TaskResponse.safeParse(task).success).toBe(true);
    expect(TaskResponse.safeParse({ ...task, createdAt: "yesterday" }).success).toBe(false);
  });

  it("taskAssignedDedupeKey is deterministic and fits the column", () => {
    const at = new Date(now);
    const key = taskAssignedDedupeKey(taskId, userId, at);
    expect(key).toBe(`task-assigned:${taskId}:${userId}:${now}`);
    expect(taskAssignedDedupeKey(taskId, userId, now)).toBe(key);
    expect(key.length).toBeLessThanOrEqual(200);
  });
});

describe("users batch query", () => {
  it("splits, dedupes and validates ids", () => {
    expect(BatchUsersQuery.parse({ ids: `${userId},${userId},${teamId}` }).ids).toEqual([
      userId,
      teamId,
    ]);
    expect(BatchUsersQuery.safeParse({ ids: "not-a-uuid" }).success).toBe(false);
  });
});

describe("notifications", () => {
  const payload = {
    taskId,
    teamId,
    taskTitle: "Draft rota",
    assignedById: teamId,
    assignedByName: "Jonas Vey",
  };

  it("CreateNotificationBody validates the TASK_ASSIGNED payload", () => {
    const body = {
      type: "TASK_ASSIGNED",
      userId,
      payload,
      dedupeKey: taskAssignedDedupeKey(taskId, userId, now),
    };
    expect(CreateNotificationBody.safeParse(body).success).toBe(true);
    expect(CreateNotificationBody.safeParse({ ...body, type: "OTHER" }).success).toBe(false);
    expect(
      CreateNotificationBody.safeParse({ ...body, payload: { ...payload, taskId: undefined } })
        .success,
    ).toBe(false);
  });

  it("ListNotificationsQuery parses unread and limit from strings", () => {
    expect(ListNotificationsQuery.parse({ unread: "true", limit: "10" })).toEqual({
      unread: true,
      limit: 10,
    });
    expect(ListNotificationsQuery.parse({})).toEqual({ limit: 50 });
    expect(ListNotificationsQuery.safeParse({ unread: "yes" }).success).toBe(false);
    expect(ListNotificationsQuery.safeParse({ limit: "500" }).success).toBe(false);
  });

  it("NotificationListResponse includes unreadCount", () => {
    const n = { id: taskId, userId, type: "TASK_ASSIGNED", payload, readAt: null, createdAt: now };
    expect(NotificationListResponse.safeParse({ items: [n], unreadCount: 1 }).success).toBe(true);
    expect(NotificationListResponse.safeParse({ items: [n] }).success).toBe(false);
    expect(
      NotificationListResponse.safeParse({ items: [{ ...n, dedupeKey: "k" }], unreadCount: 1 })
        .success,
    ).toBe(false);
  });
});

describe("ErrorResponse", () => {
  it("accepts the standard shape and rejects unknown codes", () => {
    expect(
      ErrorResponse.safeParse({
        error: { code: "NOT_FOUND", message: "Task not found", requestId: "req_12345678" },
      }).success,
    ).toBe(true);
    expect(ErrorResponse.safeParse({ error: { code: "OOPS", message: "x" } }).success).toBe(false);
  });
});
