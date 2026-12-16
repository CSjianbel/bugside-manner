import { Router, type RequestHandler } from "express";
import {
  IdParams,
  ListNotificationsQuery,
  NotificationListResponse,
  NotificationResponse,
  type ApiNotificationListResponse,
  type ApiNotificationResponse,
  type Logger,
  type ServiceClient,
} from "@task-manager/shared";
import { parseUpstream } from "../upstream-errors.js";
import { parseInput } from "../validate.js";

// The shared list schema strips unknown top-level keys; reject them instead so a
// leaking upstream is a 502, not a silent pass-through.
const ListResponse = NotificationListResponse.strict();

export type NotificationRouteDeps = {
  log: Logger;
  notify: ServiceClient;
  requireSession: RequestHandler[];
};

export function notificationRoutes({ log, notify, requireSession }: NotificationRouteDeps): Router {
  const router = Router();

  router.get("/api/notifications", ...requireSession, async (req, res) => {
    // Only validated params are forwarded. The recipient is the session user
    // (x-user-id), so a browser-supplied userId and unknown keys are dropped.
    const query = parseInput(ListNotificationsQuery, req.query);
    const params = new URLSearchParams();
    if (query.unread !== undefined) params.set("unread", String(query.unread));
    params.set("limit", String(query.limit));
    const path = `/notifications?${params.toString()}`;
    const list = parseUpstream(ListResponse, await notify.get(path), {
      service: "notify",
      method: "GET",
      path,
    });
    res.json(list satisfies ApiNotificationListResponse);
  });

  router.post("/api/notifications/:id/read", ...requireSession, async (req, res) => {
    const { id } = parseInput(IdParams, req.params);
    const path = `/notifications/${id}/read`;
    const notification = parseUpstream(NotificationResponse, await notify.post(path), {
      service: "notify",
      method: "POST",
      path,
    });
    log.info({ notificationId: notification.id }, "notification read");
    res.json(notification satisfies ApiNotificationResponse);
  });

  return router;
}
