/** Notify service contracts (internal). */
import { z } from "zod";
import { Id, QueryBoolean, Timestamp } from "./common.js";

export const NotificationType = z.enum(["TASK_ASSIGNED"]);
export type NotificationType = z.infer<typeof NotificationType>;

/** Snapshot taken at assignment time; later renames do not change it. */
export const TaskAssignedPayload = z.object({
  taskId: Id,
  teamId: Id,
  taskTitle: z.string().min(1).max(200),
  assignedById: Id,
  assignedByName: z.string().min(1).max(100),
});
export type TaskAssignedPayload = z.infer<typeof TaskAssignedPayload>;

/** Max length matches the `dedupeKey varchar(200)` column. */
export const DedupeKey = z.string().min(1).max(200);

/** `POST /notifications`. Discriminated on `type` so new types add their own payload. */
export const CreateNotificationBody = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("TASK_ASSIGNED"),
    /** The recipient. */
    userId: Id,
    payload: TaskAssignedPayload,
    dedupeKey: DedupeKey,
  }),
]);
export type CreateNotificationBody = z.infer<typeof CreateNotificationBody>;

const notificationBase = {
  id: Id,
  /** The recipient. */
  userId: Id,
  readAt: Timestamp.nullable(),
  createdAt: Timestamp,
};

/** `dedupeKey` and `requestId` are stored but not returned. */
export const NotificationResponse = z.discriminatedUnion("type", [
  z.strictObject({
    ...notificationBase,
    type: z.literal("TASK_ASSIGNED"),
    payload: TaskAssignedPayload,
  }),
]);
export type NotificationResponse = z.infer<typeof NotificationResponse>;

/** `GET /notifications?unread=&limit=`. Recipient comes from `x-user-id`, never the query. */
export const ListNotificationsQuery = z.object({
  /** `true`: only unread. `false` or absent: all. */
  unread: QueryBoolean.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ListNotificationsQuery = z.input<typeof ListNotificationsQuery>;
export type ListNotificationsQueryParsed = z.output<typeof ListNotificationsQuery>;

/**
 * Newest first (`createdAt` desc, then `id`), at most `limit` items.
 * `unreadCount` is the caller's total unread count, independent of the filter and limit.
 */
export const NotificationListResponse = z.strictObject({
  items: z.array(NotificationResponse),
  unreadCount: z.number().int().min(0),
});
export type NotificationListResponse = z.infer<typeof NotificationListResponse>;
