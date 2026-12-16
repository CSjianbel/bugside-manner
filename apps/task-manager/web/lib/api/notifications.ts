import {
  ApiNotificationListResponse,
  ApiNotificationResponse,
} from "@task-manager/shared/contracts";
import { apiFetch } from "./client";

/** Polling waits for each answer, so a request that hangs must give up. */
export const loadNotifications = () =>
  apiFetch("/api/notifications", {
    schema: ApiNotificationListResponse,
    signal: AbortSignal.timeout(10_000),
  });

export const markNotificationRead = (id: string) =>
  apiFetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
    method: "POST",
    schema: ApiNotificationResponse,
  });
