import { Router } from "express";
import { CreateNotificationBody, getContext, type Logger } from "@task-manager/shared";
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

  return router;
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}
