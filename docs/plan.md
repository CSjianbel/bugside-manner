# Plan: bug-triage-swarm

Status: **approved**. Phases 1 and 2 (skeleton and demo app) are built and tested.

Current focus: waiting for approval to start phase 3. The triage swarm (phase 3 onward) is on hold, and sections 8 and later describe it for reference only.

## 1. Goal

An AI agent swarm picks up bug reports for a microservices app. It reproduces each bug, traces it across services using request IDs and logs, finds the root cause and proposes a tested fix. A human approves the fix. The swarm learns about an app only through that app's `swarm.config.yaml`. The demo target is a team task manager.

## 2. Repository layout

```
apps/task-manager/
  web/                      Next.js UI (no business logic)
  services/
    gateway/                Express: auth check, request IDs, routing
    users/                  Express + Prisma: users, teams, login
    tasks/                  Express + Prisma: tasks, assignment
    notify/                 Express + Prisma: notifications
  shared/                   (proposed) logger, request-ID context, HTTP client, error handler
  db/init/                  MySQL init SQL: schemas and per-service logins
  docker-compose.yml
  swarm.config.yaml
swarm/
  src/agents/               coordinator, reproducer, investigator, fixer, reviewer
  src/coordinator.ts
  src/config.ts             loads and validates swarm.config.yaml
  tests/
dashboard/                  Next.js app that shows swarm runs
docs/
package.json                npm workspaces root
README.md
CLAUDE.md
```

`apps/task-manager/shared/` is not in the brief. I propose it so the four services share one logger and one request-ID setup instead of copying them. It lives inside the app, so `swarm/` still never imports from `apps/`.

## 3. Database

There is one MySQL 8 server with one schema and one login per service. Each login has privileges only on its own schema. A service that tried to read another service's tables would get a permission error, not just break a convention.

| Schema      | Login        | Owner service |
| ----------- | ------------ | ------------- |
| `users_db`  | `users_svc`  | users         |
| `tasks_db`  | `tasks_svc`  | tasks         |
| `notify_db` | `notify_svc` | notify        |

Each schema also gets a `<name>_shadow` schema that only its own login can use. `prisma migrate dev` needs it.

Tests use a **separate MySQL container** (Compose profile `test`, data on tmpfs) with the same schemas and logins. The swarm's reproducer and reviewer use this container too, so they never touch dev data.

IDs are UUIDs (`CHAR(36)`). That way IDs from different services can't collide, and they can't be enumerated.

### users_db

**User**

| Column       | Type         | Notes  |
| ------------ | ------------ | ------ |
| id           | uuid PK      |        |
| email        | varchar(255) | unique |
| name         | varchar(100) |        |
| passwordHash | varchar(255) | bcrypt |
| createdAt    | datetime     |        |
| updatedAt    | datetime     |        |

**Team**

| Column    | Type         | Notes     |
| --------- | ------------ | --------- |
| id        | uuid PK      |           |
| name      | varchar(100) |           |
| createdBy | uuid         | FK → User |
| createdAt | datetime     |           |

**TeamMember**

| Column   | Type                | Notes              |
| -------- | ------------------- | ------------------ |
| teamId   | uuid                | PK part, FK → Team |
| userId   | uuid                | PK part, FK → User |
| role     | enum(OWNER, MEMBER) |                    |
| joinedAt | datetime            |                    |

### tasks_db

**Task**

| Column      | Type                          | Notes                                          |
| ----------- | ----------------------------- | ---------------------------------------------- |
| id          | uuid PK                       |                                                |
| teamId      | uuid                          | lives in users_db: not a FK, checked over REST |
| title       | varchar(200)                  |                                                |
| description | text                          | nullable                                       |
| status      | enum(TODO, IN_PROGRESS, DONE) | default TODO                                   |
| creatorId   | uuid                          | lives in users_db                              |
| assigneeId  | uuid                          | nullable, lives in users_db                    |
| dueDate     | date                          | nullable                                       |
| createdAt   | datetime                      |                                                |
| updatedAt   | datetime                      |                                                |

Indexes: `(teamId, status)` and `(assigneeId)`.

### notify_db

**Notification**

| Column    | Type                | Notes                                                          |
| --------- | ------------------- | -------------------------------------------------------------- |
| id        | uuid PK             |                                                                |
| userId    | uuid                | recipient, lives in users_db                                   |
| type      | enum(TASK_ASSIGNED) | room for more types later                                      |
| payload   | json                | e.g. taskId, title, assignedBy                                 |
| dedupeKey | varchar(200)        | unique, e.g. `task-assigned:<taskId>:<assigneeId>:<updatedAt>` |
| requestId | varchar(64)         | the request that caused it, for tracing                        |
| readAt    | datetime            | nullable                                                       |
| createdAt | datetime            |                                                                |

Index: `(userId, readAt)`.

## 4. API endpoints

### Gateway (public, host port 4000)

The gateway:

1. assigns `x-request-id`, or keeps a valid incoming one,
2. checks the JWT in the httpOnly `session` cookie,
3. forwards the request to a service with `x-request-id` and `x-user-id` headers, and
4. logs one line per request.

| Method | Path                                     | Auth | Forwards to                                                    |
| ------ | ---------------------------------------- | ---- | -------------------------------------------------------------- |
| POST   | `/api/auth/register`                     | none | users `POST /auth/register`                                    |
| POST   | `/api/auth/login`                        | none | users `POST /auth/login`, then sets the cookie                 |
| POST   | `/api/auth/logout`                       | yes  | clears the cookie (gateway only)                               |
| GET    | `/api/me`                                | yes  | users `GET /users/:id`                                         |
| GET    | `/api/teams`                             | yes  | users `GET /teams?memberId=`                                   |
| POST   | `/api/teams`                             | yes  | users `POST /teams`                                            |
| GET    | `/api/teams/:teamId/members`             | yes  | users `GET /teams/:teamId/members`                             |
| POST   | `/api/teams/:teamId/members`             | yes  | users `POST /teams/:teamId/members` (adds by email)            |
| GET    | `/api/tasks?teamId=&status=&assigneeId=` | yes  | tasks `GET /tasks`                                             |
| POST   | `/api/tasks`                             | yes  | tasks `POST /tasks`                                            |
| GET    | `/api/tasks/:id`                         | yes  | tasks `GET /tasks/:id`                                         |
| PATCH  | `/api/tasks/:id`                         | yes  | tasks `PATCH /tasks/:id` (title, description, status, dueDate) |
| POST   | `/api/tasks/:id/assign`                  | yes  | tasks `POST /tasks/:id/assign` `{ assigneeId }`                |
| GET    | `/api/notifications?unread=true`         | yes  | notify `GET /notifications?userId=`                            |
| POST   | `/api/notifications/:id/read`            | yes  | notify `POST /notifications/:id/read`                          |
| GET    | `/health`                                | none | gateway liveness                                               |
| GET    | `/ready`                                 | none | checks all three services' `/ready`                            |

### Users service (internal only)

| Method | Path                             | Purpose                                                     |
| ------ | -------------------------------- | ----------------------------------------------------------- |
| POST   | `/auth/register`                 | create a user                                               |
| POST   | `/auth/login`                    | check the password and return a signed JWT (`sub` = userId) |
| GET    | `/users/:id`                     | one user                                                    |
| GET    | `/users?ids=a,b,c`               | batch lookup, used to show names on tasks                   |
| POST   | `/teams`                         | create a team; the caller becomes OWNER                     |
| GET    | `/teams?memberId=`               | the teams a user belongs to                                 |
| GET    | `/teams/:teamId/members`         | list members                                                |
| POST   | `/teams/:teamId/members`         | add a member (OWNER only)                                   |
| GET    | `/teams/:teamId/members/:userId` | membership check: 200 or 404                                |

### Tasks service (internal only)

| Method | Path                | Purpose                                                          |
| ------ | ------------------- | ---------------------------------------------------------------- |
| GET    | `/tasks`            | list by team, with filters; the caller must be a team member     |
| POST   | `/tasks`            | create; checks team membership through the users service         |
| GET    | `/tasks/:id`        | one task                                                         |
| PATCH  | `/tasks/:id`        | update fields                                                    |
| POST   | `/tasks/:id/assign` | check that the assignee is a team member, save, then call notify |

### Notify service (internal only)

| Method | Path                             | Purpose                                                     |
| ------ | -------------------------------- | ----------------------------------------------------------- |
| POST   | `/notifications`                 | create one; a repeated `dedupeKey` returns the existing row |
| GET    | `/notifications?userId=&unread=` | list                                                        |
| POST   | `/notifications/:id/read`        | mark as read (only the recipient can)                       |

All services expose `GET /health` (the process is up) and `GET /ready` (the DB answers `SELECT 1`). Errors use one JSON shape: `{ error: { code, message, requestId } }`.

### Main flow: assigning a task

```
browser → gateway POST /api/tasks/:id/assign            (adds request ID, checks JWT)
        → tasks   POST /tasks/:id/assign
            → users  GET /teams/:teamId/members/:assigneeId   (is the assignee in the team?)
            → saves assigneeId in tasks_db
            → notify POST /notifications                       (same request ID)
        ← 200 task
```

If the notify call fails, the assignment is still saved. The failure is logged at `error` level with the request ID, and the response is still 200. In production I would add an outbox table. Here the failure is left visible on purpose, because it's a realistic thing for the swarm to trace.

## 5. Runtime and Compose

- Services: `mysql`, `users`, `tasks`, `notify`, `gateway`, `web`. The profile `test` adds `mysql-test`.
- **Only `web` (3000) and `gateway` (4000) publish host ports.** Everything else is reachable only on the Compose network. To inspect the DB, use `docker compose exec mysql mysql …`.
- Hot reload: dependencies are installed into the image at build time. Only source folders (`src/`, `prisma/`, `shared/src/`, `web/app/`) are bind-mounted, so Linux `node_modules` never mixes with macOS ones. `tsx watch` restarts a service when its code changes, and `next dev` reloads the web app. After changing a `package.json`, run `docker compose up --build`.
- Logs go to stdout as JSON; read them with `docker compose logs`. There is no log aggregation stack (decided against Loki and Grafana).
- Every container has a `healthcheck`: services hit `/ready` and MySQL runs `mysqladmin ping`. `depends_on: condition: service_healthy` sets the startup order: mysql, then users, tasks and notify, then gateway, then web.
- Each service runs `prisma migrate deploy` before it starts.
- The seed script uses made-up data only: fictional people and teams, `@example.test` emails.

## 6. Logging and request IDs

- `pino` writes one JSON line per event with `service`, `requestId`, `userId`, `method`, `path`, `status` and `durationMs`.
- `AsyncLocalStorage` holds the request ID for the life of each request. The shared HTTP client adds it to every outgoing call automatically, so handler code can't forget it.
- With these logs, the swarm's investigator can run `docker compose logs | grep <requestId>` and see one request across all services.

## 7. Tests

- **Unit** (Vitest): pure logic such as validation, permission rules and dedupe keys.
- **Service integration** (Vitest and Supertest): each service runs against `mysql-test`. Calls to other services are stubbed at the HTTP client, so each service is tested alone.
- **Contract smoke** (Vitest): one test runs the full stack through the gateway (register, create team, create task, assign, check notification). It runs against the Compose stack.
- **Web**: a few component tests (Vitest and Testing Library) for the forms. This stays light because the web app has no logic.
- **Swarm** (later): config loading, the permission policy, and the coordinator state machine with a mocked SDK.

Root scripts: `npm test`, `npm run test:services` and `npm run test:e2e`.

## 8. Swarm design (phase 3, summary only)

- **`swarm.config.yaml`** describes the target app. It gives the repo path, the services (name, path, log source, test command), how to start the app and the test DB, the health URLs, and the request-ID header name. `config.ts` validates it with zod. No app names or paths are hardcoded in `swarm/`.
- **Agents** run through the Claude Agent SDK, each with its own `allowedTools`, a `canUseTool` guard and its own container:

| Agent        | Can do                                                   | Enforced by                                                            |
| ------------ | -------------------------------------------------------- | ---------------------------------------------------------------------- |
| coordinator  | plan, delegate, write the run record                     | no repo mount                                                          |
| reproducer   | run the app and write a failing test against the test DB | repo copy mounted rw, only the test DB network                         |
| investigator | read code and logs                                       | repo mounted **read-only**, no Edit/Write/Bash-write tools             |
| fixer        | edit code on a separate worktree branch                  | its own `git worktree`, no git credentials or remote, so it can't push |
| reviewer     | run the full test suite on the fixer's branch            | worktree mounted read-only, test DB only                               |

- The output is a branch and a report (root cause, evidence with request IDs, diff, test results). A human approves it, and the swarm never merges.
- Each run records time and token cost per agent to `runs/<id>.json`. `--mode single` runs one agent with the same tools, for comparison.

## 9. Build order

**Phase 1: scaffold and Compose up**

1. Root `package.json` with workspaces, a base `tsconfig`, ESLint, Prettier, `.gitignore` and `.nvmrc` (Node 22).
2. `shared/`: logger, request-ID middleware, HTTP client, error handler and health routes.
3. Four Express services with only `/health` and `/ready`, plus a Prisma client per service.
4. MySQL init SQL (schemas, logins, grants) and the Next.js web app with a placeholder page.
5. `docker-compose.yml` with health checks and hot reload.
6. Done when `docker compose up` shows every container healthy and a smoke test of `/ready` through the gateway passes.

**Phase 2: demo app, built by a build swarm**

Each part of the app (web, gateway, users, tasks, notify) gets a lead agent. Each lead runs a loop of its own subagents:

- **junior engineer** writes the code and tests,
- **senior engineer** reviews the code and sends it back with comments if needed,
- **QA** runs the tests and checks behavior against the API contract in this plan,
- the loop repeats until QA passes, up to a set number of rounds.

The leads work in parallel. When one part depends on another (tasks calls users, for example), they coordinate through the endpoint contracts in section 4. Any contract change goes through the orchestrator first. The detailed workflow will be designed and approved before phase 2 starts.

Work items, in dependency order:

1. Users: Prisma schema, migration, register and login with JWT, teams and members. Tests.
2. Gateway: cookie auth, proxying and request IDs. Tests.
3. Tasks: schema, CRUD, assignment with the membership check. Tests with users and notify stubbed.
4. Notify: schema, create with dedupe, list and read. Tests.
5. Web: login, team page, task board, assign dialog and notifications bell.
6. Seed script and the full-stack smoke test.

**Phase 3: swarm for one manually submitted bug**: config loader, the five agents, permissions and containers, run records, single-agent mode, and swarm tests.

**Phase 4: dashboard**: list of runs, run detail (timeline, findings, diff, cost), approve or reject.

**Phase 5: GitHub Issues pickup**: poll or webhook for issues with a label, map the issue to a bug report, and post the result back as a comment.

## 10. Design decisions (interview notes)

- **One MySQL server, separate schemas and logins.** This gives real data ownership per service with the cost of one database to run. The grants enforce the boundary, so a service that reached into another's tables would fail.
- **The gateway does authentication; services trust `x-user-id`.** Only the gateway is exposed, so services skip JWT checks. The risk is anything else on the internal network, which is acceptable for a demo. Production would use mTLS or signed internal tokens.
- **Synchronous REST plus a dedupe key** instead of a message broker. It's simpler to run and to trace. The dedupe key makes retries safe, and section 4 notes the outbox trade-off.
- **Request ID in `AsyncLocalStorage`** instead of passing it by hand. Passing it through the shared client means one forgotten argument can't break tracing.
- **Swarm limits enforced outside the prompt**, through tool allowlists, read-only mounts and missing credentials. A prompt is a request; a mount is a guarantee.
- **The app is described in config** (`swarm.config.yaml`), so the swarm can run on another app without code changes.

## 11. Decisions made

1. `apps/task-manager/shared/` holds the logger, request-ID context, HTTP client, error handler and health routes. It contains no business logic.
2. Login uses a JWT in an httpOnly cookie set by the gateway, so page scripts can't read the token.
3. Versions (the latest that work together, checked 2026-12-15):
   - Node 22
   - TypeScript 6.0 (typescript-eslint doesn't support 7 yet)
   - Express 5
   - Prisma 7.10, using the MariaDB driver adapter, which works with MySQL 8 (Prisma 8 is still a release candidate)
   - Next.js 16 and React 19
   - Vitest 5, ESLint 10
   - MySQL 8.4
4. No log aggregation stack. Logs are stdout JSON, read with `docker compose logs`.
