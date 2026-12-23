/**
 * Public `/api/*` contracts served by the gateway to the browser.
 *
 * Most shapes are identical to the internal service ones and are re-exported
 * under `Api*` names so the web app has one obvious place to look. Where the
 * browser sees something different (no JWT in auth responses), it is defined here.
 */
import { z } from "zod";
import {
  AddMemberBody,
  CreateTeamBody,
  LoginBody,
  RegisterBody,
  TeamListResponse,
  TeamMemberListResponse,
  TeamMemberResponse,
  TeamResponse,
  UserResponse,
} from "./users.js";
import {
  AssignTaskBody,
  CreateTaskBody,
  ListTasksQuery,
  TaskListResponse,
  TaskResponse,
  UpdateTaskBody,
} from "./tasks.js";
import {
  ListNotificationsQuery,
  NotificationListResponse,
  NotificationResponse,
} from "./notify.js";

/** Name of the httpOnly cookie that carries the JWT. */
export const SESSION_COOKIE = "session";
/** Cookie and JWT lifetime: 7 days. */
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

/** Request header with the version of the web app that is running in the browser. */
export const APP_VERSION_HEADER = "x-app-version";

// Auth ----------------------------------------------------------------------

export const ApiRegisterBody = RegisterBody;
export type ApiRegisterBody = z.input<typeof ApiRegisterBody>;

export const ApiLoginBody = LoginBody;
export type ApiLoginBody = z.input<typeof ApiLoginBody>;

/**
 * `POST /api/auth/register` (201) and `POST /api/auth/login` (200).
 * The token is set as the `session` cookie and is never in the body.
 */
export const ApiAuthResponse = z.strictObject({ user: UserResponse });
export type ApiAuthResponse = z.infer<typeof ApiAuthResponse>;

/** `GET /api/me`. */
export const ApiMeResponse = UserResponse;
export type ApiMeResponse = z.infer<typeof ApiMeResponse>;

// Teams ---------------------------------------------------------------------

export const ApiCreateTeamBody = CreateTeamBody;
export type ApiCreateTeamBody = z.input<typeof ApiCreateTeamBody>;
export const ApiTeamResponse = TeamResponse;
export type ApiTeamResponse = z.infer<typeof ApiTeamResponse>;
export const ApiTeamListResponse = TeamListResponse;
export type ApiTeamListResponse = z.infer<typeof ApiTeamListResponse>;
export const ApiAddMemberBody = AddMemberBody;
export type ApiAddMemberBody = z.input<typeof ApiAddMemberBody>;
export const ApiTeamMemberResponse = TeamMemberResponse;
export type ApiTeamMemberResponse = z.infer<typeof ApiTeamMemberResponse>;
export const ApiTeamMemberListResponse = TeamMemberListResponse;
export type ApiTeamMemberListResponse = z.infer<typeof ApiTeamMemberListResponse>;

// Tasks ---------------------------------------------------------------------

export const ApiListTasksQuery = ListTasksQuery;
export type ApiListTasksQuery = z.input<typeof ApiListTasksQuery>;
export const ApiCreateTaskBody = CreateTaskBody;
export type ApiCreateTaskBody = z.input<typeof ApiCreateTaskBody>;
export const ApiUpdateTaskBody = UpdateTaskBody;
export type ApiUpdateTaskBody = z.input<typeof ApiUpdateTaskBody>;
export const ApiAssignTaskBody = AssignTaskBody;
export type ApiAssignTaskBody = z.input<typeof ApiAssignTaskBody>;
export const ApiTaskResponse = TaskResponse;
export type ApiTaskResponse = z.infer<typeof ApiTaskResponse>;
export const ApiTaskListResponse = TaskListResponse;
export type ApiTaskListResponse = z.infer<typeof ApiTaskListResponse>;

// Notifications -------------------------------------------------------------

export const ApiListNotificationsQuery = ListNotificationsQuery;
export type ApiListNotificationsQuery = z.input<typeof ApiListNotificationsQuery>;
export const ApiNotificationResponse = NotificationResponse;
export type ApiNotificationResponse = z.infer<typeof ApiNotificationResponse>;
export const ApiNotificationListResponse = NotificationListResponse;
export type ApiNotificationListResponse = z.infer<typeof ApiNotificationListResponse>;
