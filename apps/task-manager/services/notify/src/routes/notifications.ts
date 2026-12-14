import { Router } from "express";
import {
  CreateNotificationBody,
  getContext,
  HttpError,
  IdParams,
  ListNotificationsQuery,
  type Logger,
  type NotificationListResponse,
} from "@task-manager/shared";
import type { PrismaClient } from "../db.js";
import { Prisma } from "../generated/prisma/client.js";
import { parse, requireCallerId } from "../http.js";
import { toNotificationResponse } from "../notification-response.js";

export type NotificationRouteDeps = {
  log: Logger;
  prisma: PrismaClient;
};

export function notificationRoutes({ log, prisma }: NotificationRouteDeps): Router {
  const router = Router();

  router.post("/notifications", async (req, res) => {
    requireCallerId();
    const body = parse(CreateNotificationBody, req.body);

    // Insert first and let the unique constraint on `dedupeKey` decide: a
    // read-then-write check would let two simultaneous requests both insert.
    try {
      const row = await prisma.notification.create({
        data: { ...body, requestId: getContext()!.requestId },
      });
      log.info(
        { notificationId: row.id, taskId: body.payload.taskId, recipientId: body.userId },
        "notification created",
      );
      res.status(201).json(toNotificationResponse(row));
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      const existing = await prisma.notification.findUnique({
        where: { dedupeKey: body.dedupeKey },
      });
      if (!existing) throw err;
      // Log what is stored and returned, which need not match this request's body.
      const stored = toNotificationResponse(existing);
      log.info(
        { notificationId: stored.id, taskId: stored.payload.taskId, recipientId: stored.userId },
        "notification deduplicated",
      );
      res.status(200).json(stored);
    }
  });

  router.get("/notifications", async (req, res) => {
    // The recipient is always the caller; the query schema strips any `userId`.
    const userId = requireCallerId();
    const { unread, limit } = parse(ListNotificationsQuery, req.query);

    // One transaction, so both reads see the same snapshot and the count matches the items.
    const [rows, unreadCount] = await prisma.$transaction([
      prisma.notification.findMany({
        where: { userId, ...(unread && { readAt: null }) },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        take: limit,
      }),
      prisma.notification.count({ where: { userId, readAt: null } }),
    ]);

    const body: NotificationListResponse = {
      items: rows.map(toNotificationResponse),
      unreadCount,
    };
    res.status(200).json(body);
  });

  router.post("/notifications/:id/read", async (req, res) => {
    const userId = requireCallerId();
    const { id } = parse(IdParams, req.params);

    // The `readAt: null` condition makes the first read atomic: of several
    // simultaneous requests only one updates the row, and `readAt` never moves.
    // Both queries filter on the recipient, so the database decides ownership.
    const { count } = await prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });
    const row = await prisma.notification.findFirst({ where: { id, userId } });
    if (!row) throw new HttpError(404, "NOT_FOUND", "Notification not found");

    const stored = toNotificationResponse(row);
    if (count === 1) {
      log.info(
        { notificationId: stored.id, taskId: stored.payload.taskId, recipientId: stored.userId },
        "notification read",
      );
    }
    res.status(200).json(stored);
  });

  return router;
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}
