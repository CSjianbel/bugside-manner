import { randomUUID } from "node:crypto";
import { pino } from "pino";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { NotificationListResponse, NotificationResponse } from "@task-manager/shared";
import { createApp } from "../src/app.js";
import { createPrisma } from "../src/db.js";

// Edge cases for `GET /notifications` (docs/contracts.md §5).
const prisma = createPrisma(process.env.DATABASE_URL!);
const app = createApp({ log: pino({ level: "silent" }), checkDb: async () => {}, prisma });

beforeEach(async () => {
  await prisma.notification.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function payload(taskTitle = "Water the office plants", assignedByName = "Robin Example") {
  return {
    taskId: randomUUID(),
    teamId: randomUUID(),
    taskTitle,
    assignedById: randomUUID(),
    assignedByName,
  };
}

function list(userId: string, query = "") {
  return request(app).get(`/notifications${query}`).set("x-user-id", userId);
}

describe("GET /notifications: edge cases", () => {
  it("shows a created notification to the recipient only, once, despite a retry", async () => {
    const sender = randomUUID();
    const recipient = randomUUID();
    const body = {
      type: "TASK_ASSIGNED",
      userId: recipient,
      payload: payload(),
      dedupeKey: `edge-${randomUUID()}`,
    };
    const post = () => request(app).post("/notifications").set("x-user-id", sender).send(body);
    const created = NotificationResponse.parse((await post()).body);
    await post();

    const mine = await list(recipient);
    expect(mine.body).toEqual({ items: [created], unreadCount: 1 });
    const theirs = await list(sender);
    expect(theirs.body).toEqual({ items: [], unreadCount: 0 });
  });

  it("lists a full page of maximum-size multibyte payloads out of a large backlog", async () => {
    const userId = randomUUID();
    const big = payload("\u{1F331}".repeat(100), "é".repeat(100));
    await prisma.notification.createMany({
      data: Array.from({ length: 2000 }, (_, i) => ({
        userId,
        type: "TASK_ASSIGNED" as const,
        payload: big,
        dedupeKey: `edge-big-${i}-${randomUUID()}`,
        requestId: "trace-edge-0001",
      })),
    });

    const res = await list(userId, "?limit=100");

    expect(res.status).toBe(200);
    const body = NotificationListResponse.parse(res.body);
    expect(body.items).toHaveLength(100);
    expect(body.items[0]!.payload).toEqual(big);
    expect(body.unreadCount).toBe(2000);
  });

  it("answers 401, not 400, when an anonymous request also has a bad query", async () => {
    const res = await request(app).get("/notifications?limit=0&unread=yes");

    expect(res.status).toBe(401);
  });
});
