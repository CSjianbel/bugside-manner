import { NotificationResponse } from "@task-manager/shared";
import type { Notification } from "./generated/prisma/client.js";

/**
 * Database row → API shape. Fields are listed one by one so that internal
 * columns (`dedupeKey`, `requestId`) can't leak. Parsing also checks the JSON
 * payload column against the contract.
 */
export function toNotificationResponse(row: Notification): NotificationResponse {
  return NotificationResponse.parse({
    id: row.id,
    userId: row.userId,
    type: row.type,
    payload: row.payload,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  });
}
