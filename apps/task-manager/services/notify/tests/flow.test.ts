import { randomUUID } from "node:crypto";
import { pino } from "pino";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  NotificationListResponse,
  NotificationResponse,
  taskAssignedDedupeKey,
} from "@task-manager/shared";
import { createApp } from "../src/app.js";
import { createPrisma } from "../src/db.js";

// The whole notify flow through the HTTP API only (docs/contracts.md §5).
const prisma = createPrisma(process.env.DATABASE_URL!);
const app = createApp({ log: pino({ level: "silent" }), checkDb: async () => {}, prisma });

beforeEach(async () => {
  await prisma.notification.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("notifications: create, list, read, list", () => {
  const assigner = randomUUID();
  const recipient = randomUUID();

  function assignment(taskTitle: string) {
    const taskId = randomUUID();
    return {
      type: "TASK_ASSIGNED" as const,
      userId: recipient,
      payload: {
        taskId,
        teamId: randomUUID(),
        taskTitle,
        assignedById: assigner,
        assignedByName: "Robin Example",
      },
      dedupeKey: taskAssignedDedupeKey(taskId, recipient, new Date()),
    };
  }

  function create(body: object) {
    return request(app).post("/notifications").set("x-user-id", assigner).send(body);
  }

  async function list(query = "", callerId: string = recipient) {
    const res = await request(app).get(`/notifications${query}`).set("x-user-id", callerId);
    expect(res.status).toBe(200);
    return NotificationListResponse.parse(res.body);
  }

  function markRead(id: string, callerId: string = recipient) {
    return request(app).post(`/notifications/${id}/read`).set("x-user-id", callerId);
  }

  it("keeps list, unread count and read state consistent", async () => {
    const firstBody = assignment("Water the office plants");
    const first = await create(firstBody);
    // Distinct createdAt values, so "newest first" is well defined.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = await create(assignment("Refill the printer"));
    expect([first.status, second.status]).toEqual([201, 201]);

    const before = await list();
    expect(before.unreadCount).toBe(2);
    expect(before.items).toEqual([second.body, first.body]);

    // The assigner is not the recipient: sees nothing and can't mark it read.
    expect(await list("", assigner)).toEqual({ items: [], unreadCount: 0 });
    expect((await markRead(first.body.id, assigner)).status).toBe(404);

    const read = await markRead(first.body.id);
    expect(read.status).toBe(200);
    const { readAt } = NotificationResponse.parse(read.body);
    expect(readAt).not.toBeNull();

    const after = await list();
    expect(after.unreadCount).toBe(1);
    expect(after.items).toEqual([second.body, read.body]);
    expect((await list("?unread=true")).items).toEqual([second.body]);

    // Retrying the create must not make it unread again.
    const retry = await create(firstBody);
    expect(retry.status).toBe(200);
    expect(retry.body).toEqual(read.body);
    expect(await list()).toEqual(after);
  });
});
