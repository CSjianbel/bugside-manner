# API contracts

The source of truth is the zod schemas in `apps/task-manager/shared/src/contracts/`. This document is the readable version. If they disagree, the schemas win, and the disagreement is a bug to report.

- Services import from `@task-manager/shared` (which re-exports the contracts).
- The web app imports from `@task-manager/shared/contracts` only. That entry imports nothing but `zod`, so it is safe in the browser.

Schema names: `<Verb><Thing>Body` for request bodies, `<Thing>Query` / `<Thing>Params` for query and route params, `<Thing>Response` / `<Thing>ListResponse` for responses. Public gateway names add an `Api` prefix (`ApiAuthResponse`). For schemas that transform input (trim, lowercase, coerce), `X` is the input type and `XParsed` the output type.

## 1. Conventions

### Data

| Thing        | Rule                                                                                                                               |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| IDs          | UUID strings (`Id`).                                                                                                               |
| Timestamps   | ISO-8601 UTC with `Z` in responses, e.g. `2026-12-15T09:30:00.000Z` (`Timestamp`). Use `toISOString()`.                            |
| Dates        | `YYYY-MM-DD` (`DateOnly`), used only for `dueDate`.                                                                                |
| Emails       | trimmed, lowercased, valid, max 255 (`Email`). Stored lowercased.                                                                  |
| Lists        | Always wrapped: `{ items: [...] }`. The notification list also has `unreadCount`; the task list also has `truncated`.              |
| Pagination   | None, except `limit` on notifications. A task list returns at most the newest 500. Teams and members lists are small in this demo. |
| Unknown keys | Ignored (stripped) in request bodies, except `UpdateTaskBody`, which rejects them (so `assigneeId` can't be sneaked into a PATCH). |
| Secrets      | No response contains `passwordHash`. The JWT appears only in users → gateway auth responses.                                       |
| Single items | Returned bare (`TaskResponse`, not `{ task }`). Auth responses are `{ user }` (plus `token` internally).                           |

### Headers

| Header          | Set by                                                      | Meaning                                                                                                                    |
| --------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `x-request-id`  | gateway (keeps a valid incoming one: `[A-Za-z0-9_-]{8,64}`) | Forwarded to every service by `createServiceClient`, echoed on every response, in every log line, stored on notifications. |
| `x-user-id`     | gateway, after verifying the JWT                            | The caller. Internal services trust it. The gateway ignores any `x-user-id` the browser sends.                             |
| `x-app-version` | web app, on every request                                   | The web app version running in the browser. Only logged by the gateway, never trusted or forwarded.                        |

The gateway's request log line also has `appVersion` (from `x-app-version`, at most 64 characters) and `userAgent` (at most 256). Email addresses inside them are replaced with `***`. A missing value is left out, and an odd one never fails the request.

### Auth rules (internal services)

- **caller**: the endpoint needs `x-user-id`. Missing → `401 UNAUTHENTICATED`.
- **none**: no `x-user-id` needed (register, login, health).

The gateway has its own rule: **session** means a valid `session` cookie (JWT, HS256, not expired). Missing or invalid → `401 UNAUTHENTICATED`.

### CORS (gateway)

The web app calls the gateway cross-origin with `credentials: "include"`. For requests whose `Origin` equals `WEB_ORIGIN` (`http://localhost:3000` locally) the gateway sends `Access-Control-Allow-Origin` with that exact origin (never `*`), `Access-Control-Allow-Credentials: true`, `Access-Control-Allow-Headers: content-type, x-request-id, x-app-version`, `Access-Control-Allow-Methods: GET, POST, PATCH, DELETE, OPTIONS`, `Access-Control-Expose-Headers: x-request-id`, `Access-Control-Max-Age: 600` and `Vary: origin`. Preflight `OPTIONS` answers `204`. Other origins get no CORS headers. In Compose the gateway port is published on `127.0.0.1` only.

### Error body

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Task not found",
    "requestId": "4c1f7e0a-...",
    "details": {}
  }
}
```

`details` is optional. For `VALIDATION_FAILED` it is `ValidationErrorDetails` (output of `z.flattenError`; build it with `validationDetails(err)`):

```json
{
  "formErrors": [],
  "fieldErrors": {
    "email": ["Enter a valid email address"],
    "password": ["Use at least 8 characters"]
  }
}
```

### Error codes (`ErrorCode`)

| Code                  | Status | When                                                                              |
| --------------------- | ------ | --------------------------------------------------------------------------------- |
| `VALIDATION_FAILED`   | 400    | body, query or params fail the schema                                             |
| `INVALID_JSON`        | 400    | body is not JSON (shared error handler)                                           |
| `UNAUTHENTICATED`     | 401    | no/invalid session (gateway), no `x-user-id` (services)                           |
| `INVALID_CREDENTIALS` | 401    | login failed (same for unknown email and wrong password)                          |
| `FORBIDDEN`           | 403    | caller can see the team but lacks the role (non-OWNER adding a member)            |
| `NOT_FOUND`           | 404    | resource missing **or the caller isn't allowed to know it exists**; unknown route |
| `CONFLICT`            | 409    | email already registered; user already a member                                   |
| `ASSIGNEE_NOT_MEMBER` | 422    | assign to a user who isn't in the task's team                                     |
| `UPSTREAM_ERROR`      | 502    | a called service answered 5xx, timed out or was unreachable                       |
| `INTERNAL`            | 500    | anything unexpected                                                               |

A request Express itself rejects keeps its 4xx status with code `VALIDATION_FAILED`: body over 100 kB (413), unsupported charset or encoding (415), badly encoded path or corrupt compressed body (400). The tasks service reports the body cases as `400`. An unknown route answers `404` with the message `Not found`.

Every endpoint can also return `500 INTERNAL`; endpoints that call another service can return `502 UPSTREAM_ERROR`. These are not repeated below.

**Upstream 4xx pass-through.** When a service calls another and gets a 4xx, it decides what that means (e.g. membership 404 → "not a member"). When the **gateway** gets a 4xx from a service, it returns the same status and the same `error` body (`code`, `message`, `details`) to the browser, with the gateway's `requestId`. 5xx, timeouts and network errors become `502 UPSTREAM_ERROR`.

### Health (every service and the gateway)

| Method | Path      | Auth | Response                                                                                       |
| ------ | --------- | ---- | ---------------------------------------------------------------------------------------------- |
| GET    | `/health` | none | 200 `HealthResponse` `{ status: "ok" }`                                                        |
| GET    | `/ready`  | none | 200 / 503 `ReadyResponse` `{ status: "ready" \| "not_ready", checks: { db: "ok" \| "fail" } }` |

The gateway's `/ready` checks are `users`, `tasks`, `notify` (each service's `/ready`).

---

## 2. Gateway (public, port 4000)

Every `/api/*` route is written explicitly; there is no catch-all proxy (so internal routes like `GET /users?ids=` and the membership check are not reachable from the browser). The gateway validates input with the same schemas before calling a service, and returns `400 VALIDATION_FAILED` itself if it fails.

| Method | Path                                     | Auth    | Calls                                 | Success                             |
| ------ | ---------------------------------------- | ------- | ------------------------------------- | ----------------------------------- |
| POST   | `/api/auth/register`                     | none    | users `POST /auth/register`           | 201 `ApiAuthResponse` + sets cookie |
| POST   | `/api/auth/login`                        | none    | users `POST /auth/login`              | 200 `ApiAuthResponse` + sets cookie |
| POST   | `/api/auth/logout`                       | none    | —                                     | 204, clears cookie                  |
| GET    | `/api/me`                                | session | users `GET /users/:id` (id from JWT)  | 200 `ApiMeResponse`                 |
| GET    | `/api/teams`                             | session | users `GET /teams`                    | 200 `ApiTeamListResponse`           |
| POST   | `/api/teams`                             | session | users `POST /teams`                   | 201 `ApiTeamResponse`               |
| GET    | `/api/teams/:teamId/members`             | session | users `GET /teams/:teamId/members`    | 200 `ApiTeamMemberListResponse`     |
| POST   | `/api/teams/:teamId/members`             | session | users `POST /teams/:teamId/members`   | 201 `ApiTeamMemberResponse`         |
| GET    | `/api/tasks?teamId=&status=&assigneeId=` | session | tasks `GET /tasks`                    | 200 `ApiTaskListResponse`           |
| POST   | `/api/tasks`                             | session | tasks `POST /tasks`                   | 201 `ApiTaskResponse`               |
| GET    | `/api/tasks/:id`                         | session | tasks `GET /tasks/:id`                | 200 `ApiTaskResponse`               |
| PATCH  | `/api/tasks/:id`                         | session | tasks `PATCH /tasks/:id`              | 200 `ApiTaskResponse`               |
| DELETE | `/api/tasks/:id`                         | session | tasks `DELETE /tasks/:id`             | 204, no body                        |
| POST   | `/api/tasks/:id/assign`                  | session | tasks `POST /tasks/:id/assign`        | 200 `ApiTaskResponse`               |
| GET    | `/api/notifications?unread=&limit=`      | session | notify `GET /notifications`           | 200 `ApiNotificationListResponse`   |
| POST   | `/api/notifications/:id/read`            | session | notify `POST /notifications/:id/read` | 200 `ApiNotificationResponse`       |

Request and error details are the same as the service endpoint each route calls (sections 3–5), plus `401 UNAUTHENTICATED` on every **session** route.

### Login / register / cookie flow

```
browser → gateway POST /api/auth/login { email, password }
            validate LoginBody (400 VALIDATION_FAILED)
        → users  POST /auth/login → 200 { user, token }  |  401 INVALID_CREDENTIALS (passed through)
        ← gateway 200 { user }    Set-Cookie: session=<token>; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800[; Secure in production]
```

- Register works the same way: users returns `201 { user, token }`, the gateway sets the cookie and returns `201 { user }`. A new user is logged in immediately.
- The token is **never** in the browser's JSON body (`ApiAuthResponse` is strict: a `token` key fails it).
- Cookie name `SESSION_COOKIE = "session"`, lifetime `SESSION_MAX_AGE_SECONDS = 604800` (7 days), same as the JWT expiry.
- **Auth middleware** (session routes): read the cookie, verify with `jose` (HS256 only, `exp` checked, `JWT_SECRET`), call `setContextUserId(sub)`. On failure: `401 UNAUTHENTICATED`, log at `warn` without the token.
- **Logout**: always `204`, sends `Set-Cookie: session=; Max-Age=0; Path=/` with the same attributes. No session needed, so an expired cookie can still be cleared.
- **`/api/me`**: if users answers 404 (the user no longer exists), the gateway returns `401 UNAUTHENTICATED` and clears the cookie.
- The web app treats any 401 from a session route as "go to login, then come back".

### Showing names on tasks

`TaskResponse` has only `creatorId` and `assigneeId`. The web app loads `GET /api/teams/:teamId/members` once per team board and joins names and emails client-side (it needs that list anyway for the assignee picker and avatars). There is no `/api/users?ids=` route.

---

## 3. Users service (internal)

### `POST /auth/register`

- **Auth**: none.
- **Body** `RegisterBody`: `email` (`Email`), `name` (trimmed, 1–100), `password` (8 chars to 72 bytes; bcrypt's limit, longer is rejected, not truncated).
- **201** `AuthServiceResponse` `{ user: UserResponse, token }`.
- **Errors**: 400 `VALIDATION_FAILED`; 409 `CONFLICT` if the email exists, with `details: { formErrors: [], fieldErrors: { email: ["An account with this email already exists"] } }` so the web can show it on the field. Detect it from the unique constraint, not a read-then-write.
- **Side effects**: creates `User` (bcryptjs, cost 10). Logs `user registered` (userId, no email or password).

### `POST /auth/login`

- **Auth**: none.
- **Body** `LoginBody`: `email` (`Email`), `password` (1–1000 chars; no strength rules at login).
- **200** `AuthServiceResponse`. JWT: HS256, `sub` = userId, `exp` = 7 days, secret `JWT_SECRET`.
- **Errors**: 400 `VALIDATION_FAILED`; 401 `INVALID_CREDENTIALS`, message `"Email or password is incorrect"`, **identical** for unknown email and wrong password (also run a bcrypt compare against a dummy hash for unknown emails so the timing matches).
- **Side effects**: logs `login failed` at `warn` with a `reason` (`unknown email`, or `wrong password` with the `userId`; no email, no password) or `login succeeded` (userId).

### `GET /users/:id`

- **Auth**: caller. Any authenticated caller may look up any user (names are not secret inside a team app).
- **Params** `IdParams`. **200** `UserResponse` `{ id, email, name, createdAt }`.
- **Errors**: 400, 401, 404 `NOT_FOUND`.

### `GET /users?ids=a,b,c`

- **Auth**: caller. Not exposed by the gateway (kept for service-to-service use).
- **Query** `BatchUsersQuery`: comma-separated UUIDs, 1–100 after de-duplication.
- **200** `UserListResponse` `{ items: UserResponse[] }`. Unknown ids are left out; order not guaranteed.
- **Errors**: 400, 401.

### `POST /teams`

- **Auth**: caller.
- **Body** `CreateTeamBody`: `name` (trimmed, 1–100). Names need not be unique.
- **201** `TeamResponse` `{ id, name, createdBy, createdAt, myRole: "OWNER" }`.
- **Errors**: 400, 401.
- **Side effects**: creates `Team` and the caller's `TeamMember(OWNER)` in **one transaction**. Logs `team created`.

### `GET /teams`

- **Auth**: caller. Lists the **caller's** teams only (from `x-user-id`). Any `memberId` query parameter is ignored.
- **200** `TeamListResponse` `{ items: TeamResponse[] }`, newest first; `myRole` is the caller's role in each.
- **Errors**: 401.

### `GET /teams/:teamId/members`

- **Auth**: caller, who must be a member of the team.
- **Params** `TeamParams`. **200** `TeamMemberListResponse` `{ items: TeamMemberResponse[] }`, `joinedAt` ascending. Each item: `{ teamId, userId, name, email, role, joinedAt }`.
- **Errors**: 400, 401, 404 `NOT_FOUND` if the team doesn't exist **or the caller is not a member**.

### `POST /teams/:teamId/members`

- **Auth**: caller, who must be the team's OWNER.
- **Params** `TeamParams`. **Body** `AddMemberBody` `{ email }`.
- **201** `TeamMemberResponse` (role `MEMBER`).
- **Errors** (checked in this order): 400; 401; 404 `NOT_FOUND` if the team doesn't exist or the caller isn't a member; 403 `FORBIDDEN` if the caller is a MEMBER; 404 `NOT_FOUND` with `fieldErrors.email` in `details` if no user has that email; 409 `CONFLICT` if already a member (also with `fieldErrors.email`).
- **Side effects**: creates `TeamMember`. Logs `member added` (teamId, userId).

### `GET /teams/:teamId/members/:userId` (membership check)

- **Auth**: caller (any internal caller; not exposed by the gateway, so no membership rule on the caller).
- **Params** `TeamMemberParams`.
- **200** `TeamMemberResponse` (includes `name`, which the tasks service uses for `assignedByName`).
- **Errors**: 400, 401, 404 `NOT_FOUND` if the team doesn't exist or the user isn't a member.
- Must be a single indexed lookup (PK `(teamId, userId)` join `User`); tasks calls it twice per assignment.

---

## 4. Tasks service (internal)

**Membership rule for every endpoint**: the caller must be a member of the task's team, checked with users `GET /teams/:teamId/members/:callerId`. If users says 404, the endpoint answers **404 `NOT_FOUND`** (never 403), so a task's or team's existence isn't revealed. A **deleted** task gets that same 404 everywhere and is in no list. If users fails (5xx/timeout), answer 502 `UPSTREAM_ERROR`.

**History**: every create, edit, assign, unassign and delete that changes something adds one `TaskHistory` entry (plan §3), saved together with the change or not at all. No endpoint returns it.

### `GET /tasks?teamId=&status=&assigneeId=`

- **Auth**: caller + membership of `teamId`.
- **Query** `ListTasksQuery`: `teamId` (required UUID), `status` (`TODO` | `IN_PROGRESS` | `DONE`, optional), `assigneeId` (UUID, optional).
- **200** `TaskListResponse` `{ items: TaskResponse[], truncated }`, `createdAt` ascending then `id`.
- **Limit**: at most 500 tasks. If more match the query, the newest 500 are returned, in the same order, and `truncated` is `true`. Otherwise it is `false`.
- **Errors**: 400, 401, 404 (not a member / no such team), 502.

### `POST /tasks`

- **Auth**: caller + membership of `body.teamId`.
- **Body** `CreateTaskBody`: `teamId`, `title` (trimmed, 1–200), `description?` (trimmed, ≤ 10 000, `""` → `null`), `dueDate?` (`YYYY-MM-DD` or `null`).
- **201** `TaskResponse` with `status: "TODO"`, `assigneeId: null`, `creatorId` = caller.
- **Errors**: 400, 401, 404, 502.
- **Side effects**: logs `task created` (taskId, teamId).

### `GET /tasks/:id`

- **Auth**: caller + membership of the task's team.
- **200** `TaskResponse`. **Errors**: 400, 401, 404 (no task, or not a member), 502.

### `PATCH /tasks/:id`

- **Auth**: caller + membership. Any member may edit any field below.
- **Body** `UpdateTaskBody` (strict): any of `title`, `description` (`null` clears), `status`, `dueDate` (`null` clears). At least one field. Unknown keys, including `assigneeId`, are a 400.
- **200** `TaskResponse` (`updatedAt` advances, unless every field already had the given value: then nothing is written).
- **Errors**: 400, 401, 404, 502.
- **Side effects**: logs `task status changed` with `from` and `to` when the status changes.

### `DELETE /tasks/:id`

- **Auth**: caller + membership. Any member may delete any of the team's tasks.
- **204**, no body.
- **Errors**: 400, 401, 404 (no task, already deleted, or not a member), 502.
- **Side effects**: a soft delete. Sets `deletedAt` and `deletedById` (the caller) and changes nothing else, `updatedAt` included. Neither is in any response. Logs `task deleted` (taskId, teamId). Notifications about the task stay; opening one says the task wasn't found.
- **No restore**, on purpose: there is no endpoint or button to undo it. Support restores a task in the database.

### `POST /tasks/:id/assign`

- **Auth**: caller + membership.
- **Body** `AssignTaskBody` `{ assigneeId: UUID | null }`. `null` unassigns.
- **200** `TaskResponse` with the new `assigneeId`.
- **Errors**: 400; 401; 404 (no task, or caller not a member); 422 `ASSIGNEE_NOT_MEMBER` (assignee is not in the task's team, including unknown user ids); 502 if **users** fails. A notify failure is **not** an error.
- **Side effects**: see the assign flow below.

#### Assign flow

```
browser → gateway POST /api/tasks/:id/assign { assigneeId }          (request ID, JWT → x-user-id)
        → tasks  POST /tasks/:id/assign
            1. load task                                              404 if missing
            2. users GET /teams/:teamId/members/:callerId             404 → 404 NOT_FOUND; keeps caller's name
            3. if assigneeId === task.assigneeId → return 200 task    (no write, no notification)
            4. if assigneeId !== null:
                 users GET /teams/:teamId/members/:assigneeId         404 → 422 ASSIGNEE_NOT_MEMBER
            5. save assigneeId (updatedAt advances)                   log "task assigned"
            6. if assigneeId !== null and assigneeId !== callerId:
                 notify POST /notifications                           same x-request-id
                   { type: "TASK_ASSIGNED", userId: assigneeId,
                     payload: { taskId, teamId, taskTitle, assignedById: callerId, assignedByName },
                     dedupeKey: taskAssignedDedupeKey(taskId, assigneeId, task.updatedAt) }
                 on failure: log at error { taskId, assigneeId }, continue
        ← 200 TaskResponse
```

- `assignedByName` comes from step 2's membership response (`TeamMemberResponse.name`). No extra users call.
- `taskTitle` is the title at assignment time (a snapshot).
- **Dedupe key**: `task-assigned:<taskId>:<assigneeId>:<updatedAt ISO after save>`. One assignment event = one key, so retrying the notify call can't duplicate. A new assignment (even back to an earlier assignee) gets a new `updatedAt` and therefore a new notification.
- **Re-assigning to the current assignee** is a 200 no-op at step 3: no DB write, no notify call, no new notification.
- **Unassigning** (`null`) and **self-assignment** create no notification.
- If notify fails, the assignment stays saved and the response is still 200 (plan §4: no outbox, on purpose).

---

## 5. Notify service (internal)

### `POST /notifications`

- **Auth**: caller (the tasks service, forwarding the assigner's `x-user-id`). Not exposed by the gateway.
- **Body** `CreateNotificationBody` (discriminated on `type`): `{ type: "TASK_ASSIGNED", userId: <recipient>, payload: TaskAssignedPayload, dedupeKey (1–200) }`.
- **201** `NotificationResponse` when created; **200** with the **existing** notification when `dedupeKey` already exists. Concurrency-safe: insert, and on the unique-constraint violation read and return the existing row.
- **Errors**: 400, 401.
- **Side effects**: stores the row with `requestId` from the request context. Logs `notification created` or `notification deduplicated`.

### `GET /notifications?unread=&limit=`

- **Auth**: caller. Recipient = `x-user-id`. A `userId` query parameter is ignored.
- **Query** `ListNotificationsQuery`: `unread` (`"true"` | `"false"`, optional; `true` = unread only), `limit` (1–100, default 50).
- **200** `NotificationListResponse` `{ items: NotificationResponse[], unreadCount }`, newest first (`createdAt` desc, then `id`). `unreadCount` is the caller's total unread, independent of `unread` and `limit`.
- **Errors**: 400, 401.

`NotificationResponse`: `{ id, userId, type: "TASK_ASSIGNED", payload: { taskId, teamId, taskTitle, assignedById, assignedByName }, readAt: Timestamp | null, createdAt }`. `dedupeKey` and `requestId` are not returned.

### `POST /notifications/:id/read`

- **Auth**: caller, who must be the recipient.
- **Params** `IdParams`. No body.
- **200** `NotificationResponse` with `readAt` set. Already read → 200, `readAt` unchanged.
- **Errors**: 400, 401, 404 `NOT_FOUND` if missing **or not the caller's**.
- **Side effects**: logs `notification read` (first time only).

---

## 6. Decisions

Refinements beyond `docs/plan.md`:

1. **Register also logs in.** users `POST /auth/register` returns `{ user, token }` and the gateway sets the cookie, so the web goes straight to the teams screen.
2. **Logout needs no session** and always returns 204 (plan said "auth: yes"). Clearing a cookie is harmless and must work when the token has already expired.
3. **Caller identity always comes from `x-user-id`, never the query string.** users `GET /teams` drops the plan's `?memberId=` and notify `GET /notifications` drops `?userId=`. This removes a class of "read someone else's data" bugs.
4. **404, not 403, for teams/tasks the caller isn't in.** 403 is used only where the caller can already see the team (non-OWNER adding a member).
5. **Names on tasks are joined client-side** from `GET /api/teams/:teamId/members`. The members list includes `name` and `email` for avatars. `/users?ids=` stays internal.
6. **`assignedByName` comes from the caller's membership check** (`TeamMemberResponse` includes `name`), so assignment costs no extra users call.
7. **Dedupe key** is `task-assigned:<taskId>:<assigneeId>:<task.updatedAt ISO after save>` (plan's format), built with `taskAssignedDedupeKey`. Re-assigning to the current assignee is a no-op; unassign and self-assign send nothing.
8. **Assign accepts `assigneeId: null`** to unassign. PATCH cannot change the assignee (strict schema), so all assignment goes through one audited path.
9. **Assignee not in the team → 422 `ASSIGNEE_NOT_MEMBER`**, distinct from 404 so the UI can tell "task gone" from "pick someone else".
10. **Validation errors carry `z.flattenError` details**; register and add-member conflicts reuse that shape on the `email` field for field-level UI errors.
11. **Passwords**: 8 chars minimum, 72 bytes maximum at register (bcrypt limit); login only checks presence.
12. **`myRole` on teams** lets the web show the add-member form only to owners without an extra call.
13. **No pagination** except `limit` (default 50, max 100) on notifications; `unreadCount` is returned with the list so the bell needs one request per poll. A task list is capped at the newest 500, and `truncated` says when older ones were left out, so the board can tell people instead of hiding them silently.
14. **Notify returns 201 vs 200** to tell "created" from "deduplicated"; `dedupeKey` and `requestId` are internal and not in responses.
15. **Deleting is soft, final for users, and open to every member**, like editing. A deleted task answers 404 rather than 410, so the reply is the same whether or not the task ever existed. If it is deleted while an edit or assignment is under way, that request also gets the 404 and writes nothing.
16. **New tasks are unassigned.** `CreateTaskBody` has no `assigneeId`; the web calls assign afterwards if needed, so every assignment notifies through the same flow.
