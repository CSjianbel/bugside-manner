# Plan: Bugside Manner

Status: **approved**. The demo app (sections 3 to 7) is built and tested. The triage tool (section 8) is being built, one ticket at a time.

The spec and tickets are in `.scratch/support-triage/`. This file holds the design.

## 1. Goal

Bugside Manner is a first line of support for any app. The name is a pun on "bedside manner": the app is the patient, and the tool examines it calmly and explains what it found in plain words.

An engineer pastes a message from a client or the success team, often vague and non-technical. One agent investigates the app without being able to change it, and reports what is wrong, the evidence, what to do next, and SQL to review if data needs fixing.

The cause may be a bug, bad data, an accidental delete, the client's browser or network, an outage, or a misunderstanding. The tool never changes data, edits code or replies to a client. A person does all three.

It must work on another app by changing one config file. The first target is the team task manager in this repo.

This replaces an earlier plan for a five-agent swarm that wrote and tested fixes. Section 10 says why.

## 2. Repository layout

```
apps/task-manager/
  web/                      Next.js UI (no business logic)
  services/
    gateway/                Express: auth check, request IDs, routing
    users/                  Express + Prisma: users, teams, login
    tasks/                  Express + Prisma: tasks, assignment
    notify/                 Express + Prisma: notifications
  shared/                   logger, request-ID context, HTTP client, error handler, API contracts
  db/init/                  MySQL init SQL: schemas and per-service logins
  db/triage-login.sh        creates the triage tool's read-only login
  e2e/                      end-to-end tests and the seed script
  testing/                  with-test-db: a throwaway MySQL per test run
  docker-compose.yml
  docker-compose.triage.yml publishes MySQL on loopback for the triage tool
  triage.config.yaml        describes this app to the triage tool
triage/
  server/                   Express: cases, live updates, the agent, its code, database, log and health tools, report checks
  web/                      Next.js: ticket form, case page; (planned) inbox, dashboard
build-swarm/                scripts and briefs of the swarm that built the demo app
docs/
.scratch/support-triage/    spec and tickets
```

The triage server is grouped by feature:

```
triage/server/
  src/
    index.ts                starts the server
    app.ts                  builds the Express app
    contracts.ts            the API, shared with triage/web
    http/                   errors, own-page-only
    cases/                  case routes, runner, store, report check, the investigator interface
    agent/                  the investigator that uses the Agent SDK, its instructions
      tools/                agent-tool, code, database, log and health tools
    target/                 the app that is investigated: config, source files, database, logs, size limit
  tests/                    the same folders as src/; shared helpers and tests of the whole tool at the top
```

Imports go one way, and ESLint refuses the others:

| Folder   | May import from   |
| -------- | ----------------- |
| `agent`  | `cases`, `target` |
| `cases`  | `target`, `http`  |
| `target` | none of them      |
| `http`   | none of them      |

Every folder may use `contracts.ts`. Only `index.ts` and `app.ts` put the parts together, and no folder imports those two.

## 3. Database

There is one MySQL 8 server with one schema and one login per service. Each login has privileges only on its own schema. A service that tried to read another service's tables would get a permission error, not just break a convention.

| Schema      | Login        | Owner service |
| ----------- | ------------ | ------------- |
| `users_db`  | `users_svc`  | users         |
| `tasks_db`  | `tasks_svc`  | tasks         |
| `notify_db` | `notify_svc` | notify        |

Each schema also gets a `<name>_shadow` schema that only its own login can use. `prisma migrate dev` needs it. New migrations are created on a throwaway MySQL (section 7), never on the stack's.

Tests never touch dev data. Each run gets a **throwaway MySQL** with the same schemas and logins (section 7). The triage tool's database tests use one too.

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
| deletedAt   | datetime                      | nullable; set means deleted                    |
| deletedById | uuid                          | nullable, lives in users_db                    |

Deleting a task is a soft delete: the row stays, with who deleted it and when, and nothing else on it changes (not even `updatedAt`). The API treats a deleted task as if it didn't exist.

Indexes: `(teamId, status)` and `(assigneeId)`.

**TaskHistory**

| Column    | Type                            | Notes                                                              |
| --------- | ------------------------------- | ------------------------------------------------------------------ |
| id        | bigint PK                       | auto-increment, so it is also the order of the changes             |
| taskId    | uuid                            | FK → Task; a task with history can't be removed from the database  |
| action    | enum(CREATED, UPDATED, DELETED) | a status change, assign or unassign is an `UPDATED`                |
| changes   | json                            | changed fields only, e.g. `{"status":{"from":"TODO","to":"DONE"}}` |
| actorId   | uuid                            | who did it, lives in users_db                                      |
| requestId | varchar(64)                     | the request that did it, for tracing                               |
| createdAt | datetime                        |                                                                    |

Every change to a task through the API adds one entry, in the same transaction. A request that changes nothing adds none. No API returns the history; it is for support. A change made directly in the database, such as a support fix, leaves no entry.

Index: `(taskId)`.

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
| DELETE | `/api/tasks/:id`                         | yes  | tasks `DELETE /tasks/:id`                                      |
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
| DELETE | `/tasks/:id`        | soft delete; any team member can                                 |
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

If the notify call fails, the assignment is still saved. The failure is logged at `error` level with the request ID, and the response is still 200. In production I would add an outbox table. Here the failure is only logged, which keeps the demo simple.

## 5. Runtime and Compose

- Services: `mysql`, `users`, `tasks`, `notify`, `gateway`, `web`.
- **Only `web` (3000) and `gateway` (4000) publish host ports.** Everything else is reachable only on the Compose network. The one exception is `docker-compose.triage.yml`, which `npm run triage:db` adds to publish MySQL on loopback (3307). To inspect the DB, use `docker compose exec mysql mysql …`.
- Hot reload: dependencies are installed into the image at build time. Only source folders (`src/`, `prisma/`, `shared/src/`, `web/app/`) are bind-mounted, so Linux `node_modules` never mixes with macOS ones. `tsx watch` restarts a service when its code changes, and `next dev` reloads the web app. After changing a `package.json`, run `docker compose up --build`.
- Logs go to stdout as JSON; read them with `docker compose logs`. There is no log aggregation stack (decided against Loki and Grafana).
- Every container has a `healthcheck`: services hit `/ready` and MySQL runs `mysqladmin ping`. `depends_on: condition: service_healthy` sets the startup order: mysql, then users, tasks and notify, then gateway, then web.
- Each service runs `prisma migrate deploy` before it starts.
- The seed script uses made-up data only: fictional people and teams, `@example.test` emails.

## 6. Logging and request IDs

- `pino` writes one JSON line per event with `service`, `requestId`, `userId`, `method`, `path`, `status` and `durationMs`.
- The gateway's request line also has the browser's `userAgent` and the web app's `appVersion`, so an engineer can spot a browser-specific problem or an old cached version. Both come from the client, so they are cut to a fixed length and only logged. The version is the one in `web/package.json` unless the build sets `NEXT_PUBLIC_APP_VERSION`, so builds can only be told apart if one of the two changes with each release.
- A failed login logs the reason, and the user ID when the account exists. The response never says which it was, so it doesn't reveal who has an account.
- `AsyncLocalStorage` holds the request ID for the life of each request. The shared HTTP client adds it to every outgoing call automatically, so handler code can't forget it.
- With these logs, one request can be followed across all services: `docker compose logs | grep <requestId>`. The triage agent does the same through its log tool.

## 7. Tests

- **Unit** (Vitest): pure logic such as validation, permission rules and dedupe keys.
- **Service integration** (Vitest and Supertest): each service runs against a real MySQL. Calls to other services are stubbed at the HTTP client, so each service is tested alone.
- **Contract smoke** (Vitest): one test runs the full stack through the gateway (register, create team, create task, assign, check notification). It runs against the Compose stack.
- **Web**: a few component tests (Vitest and Testing Library) for the forms. This stays light because the web app has no logic.
- **Triage**: the server's HTTP API with a scripted investigator, the page with a stubbed API, and each agent tool called directly. The agent itself runs on the real Agent SDK against a fake model API. `npm test` never calls a model.

**Every test run gets its own database.** `npm run with-test-db -- <command>` starts a throwaway MySQL with the stack's image and init script, on a free loopback port and with its data in memory. It runs the command, removes the container and passes on the exit code. A shared test database was simpler, but one branch's migration broke another branch's tests. The wrapper passes only the address and the container's name, and each service adds its own login and schema, so a service that reads another's tables fails its tests. `npm test` therefore needs Docker running, but not the stack.

**GitHub checks every pull request and every push to `main`** (`.github/workflows/ci.yml`). Typecheck, lint, formatting and `npm test` are separate jobs, so one failure doesn't hide another. Each job runs the same root script a person would, so a local pass predicts a CI pass. The repository is public, so CI has read-only access and no secrets, and its actions are pinned to exact commits. It can't call a Claude model, because it has no key. The end-to-end tests stay out, because they need the full stack.

Root scripts: `npm test`, `npm run test:services`, `npm run test:triage` and `npm run test:e2e`.

## 8. Triage design

```
browser (triage/web :3500)
   │ paste ticket                      ▲ live steps, then report
   ▼                                   │
triage/server :4500 ── one agent ── read-only tools ──► app source folder
   │                                               ├──► database (SELECT-only login)
   └─ runs/<case-id>/ (case, steps, report)        └──► logs, health checks
```

1. **Read** the message: who, what, when, which part of the app.
2. **Locate** the person and their records, then the requests around that time.
3. **Test several explanations** against evidence, and record what was ruled out.
4. **Report**, or ask the client specific questions if the evidence isn't there.
5. **The engineer reviews**, acts, and marks the report right or wrong.

### Report

| Field                            | Notes                                                                                                                   |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Summary, client impact, severity | Plain language first. Flags security issues and whether others are affected                                             |
| Category                         | `code_bug`, `data_issue`, `restore`, `client_environment`, `infrastructure`, `expected_behavior`, `needs_info`          |
| Area                             | The part of the app the client was using, from the list in the app's config, or "other". Left out if the app lists none |
| Cause and confidence             | `confirmed`, `likely` or `unknown`                                                                                      |
| Evidence                         | Each item points to a file and line, a request ID or a query, and is marked as found or not                             |
| Ruled out                        | What else was considered, and why not                                                                                   |
| Next steps                       | For the engineer                                                                                                        |
| Data fix (optional)              | Preview `SELECT`, expected row count, fix, rollback, verify query, warnings                                             |
| Code fix (optional)              | Description and a short snippet. No patches                                                                             |
| Draft client reply, questions    | Never sent automatically                                                                                                |

- **Category is the root cause; fixes are separate.** Data damaged by a bug is a `code_bug` that also has a data fix. `data_issue` means no code path explains it.
- **Area is where, category is why.** Services are how the code is split, not how clients see the app, so each app lists its own areas.
- **Client-side causes are usually "likely".** The report must give a check that would confirm it. "Clear your cache" without evidence is a wrong answer.
- **The server checks the evidence.** It looks up each cited file and line, and keeps what the tools returned during the run. A request ID must be the request ID of a log line the agent was shown, or a whole text value in a database row. A query must have run without an error. An ID that is only in the ticket, or in a query the agent wrote, doesn't count.
- **"Confirmed" needs evidence that was found.** Without any, the server lowers it to "likely" and the page says so.

### Limits, enforced outside the prompt

- **No built-in tools.** The Agent SDK runs with `tools: []`, only our tools allowed, `permissionMode: "dontAsk"` and `settingSources: []`. The server checks the tool list the session reports at start and aborts if it differs from ours plus `StructuredOutput`, which the SDK adds to return the report.
- **Nothing from the engineer's computer.** `settingSources: []` skips settings and `CLAUDE.md` files, but not claude.ai connectors or auto memory, so those are switched off separately. `verbatimPrompts: true` matters most: without it, a ticket that contains `@/some/file` puts that file in the prompt, even with no tools. Tests run the real SDK against a fake model API to prove all of this except the memory and connector switches.
- **Files:** the agent can only open a path that walking the source folder found. The walk skips links, `.env` files and exclusions, so `..` and absolute paths never match anything.
- **Result size:** no tool result or error is longer than 30,000 characters, and it says when it was cut. `defineTool` applies the limit, so a new tool made with it needs no extra code. Tools still cut in their own way first, to say how to see the rest. The SDK would swap a larger one for a preview and a file the agent can't open.
- **Database:** a `SELECT`-only login that can't read password hashes. Tests prove what it can't do with a plain MySQL client, so none of our own checks are involved. On top of that, a query stops after 10 seconds (it is ended on the server too), 100 rows, 25,000 characters or 20 MB received, and the agent is told what was cut. Each query has its own connection, so nothing it sets or locks is left for the next.
- **The one thing a `SELECT`-only login can still change is its own password**, because MySQL allows that to every login. The tool's sessions are read-only, which blocks it. It can also lock rows for a moment with `SELECT ... FOR SHARE`. The tool refuses that wording, and the time limit ends whatever gets past it.
- **Logs:** what the agent searches for is never part of a command. The server runs one fixed `docker compose logs` command, or opens one file, and filters the lines itself. Only the period is passed on, and the server writes that itself. A search stops after 20 seconds and shows at most 100 lines or 25,000 characters, the latest ones, and says what was cut.
- **Health:** the agent can ask only the addresses in the config, with `GET`. Redirects aren't followed, and each address gets 5 seconds.
- **Untrusted text:** tickets, log lines and database values are data, never instructions.
- **Spend:** caps of 60 turns, $2 and 10 minutes per run. What a run used is saved, also when it hits a cap.

### App config

`triage.config.yaml` lives in the target app's folder. It holds the name and description, source folder and exclusions, services and how they connect, log source, database schemas (the connection comes from a named environment variable), the areas of the app as its clients see them (optional), request-ID field, health URL and docs worth reading. `triage/` never names a specific app in its code.

### Measuring it

Practice tickets, their setup and their expected answers live outside this repository, so the agent can't find them. Nothing about them is written here.

### Known limits

- Saved cases hold client messages and email addresses in plain text, and nothing deletes them. Set a rule for that before real client data is used.
- Local use only. The triage page has no login, so it must not be put on a network as is.
- Docker logs disappear when containers are removed or rebuilt, so old incidents can't be investigated. The agent is told when there are no logs from the time it asks about.
- Plain-text log lines, such as the web app's, have no level, user or request ID. They can only be found by text, service or time.
- The agent can't see deploy or commit history yet. "What changed recently" is often the best clue in support, so this is the first thing to add next.

## 9. Build order

Phases 1 (scaffold) and 2 (demo app) are done. Phase 2 was built by a swarm of Claude Code agents, described in `docs/build-swarm.md`.

The triage tool is built from the tickets in `.scratch/support-triage/issues/`, in this order:

1. **Prepare the app (01 to 04):** list limit fix, task delete, task history, client signals in the logs.
2. **Core tool (05 to 08):** ticket form and case page, then the agent with code, database and log tools.
3. **Name and look (16 and 17):** the rename, then a redesign as a plain work tool. They come here so the later screens are built once.
4. **Report (09 and 10):** the checked report and suggested data fixes.
5. **Support features (11 to 13):** follow-up questions, untrusted text handling, inbox and verdicts.
6. **Dashboard (18):** totals across cases, once they have categories and verdicts.
7. **Prove it (14 and 15):** a second app, then measuring and tuning.

## 10. Design decisions (interview notes)

- **One MySQL server, separate schemas and logins.** This gives real data ownership per service with the cost of one database to run. The grants enforce the boundary, so a service that reached into another's tables would fail.
- **The gateway does authentication; services trust `x-user-id`.** Only the gateway is exposed, so services skip JWT checks. The risk is anything else on the internal network, which is acceptable for a demo. Production would use mTLS or signed internal tokens.
- **Synchronous REST plus a dedupe key** instead of a message broker. It's simpler to run and to trace. The dedupe key makes retries safe, and section 4 notes the outbox trade-off.
- **Request ID in `AsyncLocalStorage`** instead of passing it by hand. Passing it through the shared client means one forgotten argument can't break tracing.
- **Deleting a task is a soft delete, and there is deliberately no restore button.** The row records who deleted it and when, so support can trace an accidental delete and restore exactly the right rows. Restoring is a support task, reviewed by a person. The cost is that every query has to leave deleted rows out, so all access to a single existing task goes through two shared functions, one to load and one to change it, and both skip deleted rows.
- **Task history is saved in the same transaction as the change.** The logs also show what happened, but they are lost with the containers and don't hold the old values. The row is locked before it is read, so two people editing at once each get a correct "before" value. The cost is a few extra queries per change, and that edits to the same task take turns. Entries say what changed instead of naming a kind of edit, because one edit can change the title and the status together.
- **Triage limits enforced outside the prompt**, through the tool list, the database login and path checks. A prompt is a request; a missing permission is a guarantee.
- **File access is a list, not a path check.** Resolving a path and checking where it ends up is easy to get wrong (links, `..`, letter case). Comparing it with the files a walk found is one rule. The cost is a walk per call, which takes milliseconds here.
- **Code search is literal text, not patterns.** A slow pattern would block the whole server, including the timer that stops the run.
- **One agent, not a swarm, for triage.** In an investigation each finding decides the next step, so splitting it into roles adds hand-offs without adding value. The build swarm was different: five parts could be built in parallel against fixed contracts.
- **The triage tool suggests, people act.** It has no way to run a fix, so a wrong answer costs reading time, not data.
- **The triage server is grouped by feature, not by layer.** Express has no official layout. Layers (`controllers/`, `services/`, `repositories/`) fit a server that is mostly routes over tables. This one is mostly an agent and its tools, which have no controller or repository, so nearly everything would end up in `services/`.
  - Imports go one way, so the code that reads the app doesn't know about the agent, and the case flow works with any investigator. That is what lets the tests use a scripted one. A lint rule keeps it so, because a rule that is only written down gets broken.
  - The size limit for the lines or rows of one call is in `target`, because the database and logs cut what they return at it. The agent's limit per result is that plus room to say what was cut, so the two can't drift apart.
- **The app is described in config** (`triage.config.yaml`), so the tool can run on another app without code changes.
- **Live updates use server-sent events, and each event is the whole case.** Updates only go one way, so WebSockets would add nothing. A page that reconnects or refreshes gets the full state in one event, so there is no missed-event logic. The cost is resending earlier steps, which is small for one case.
- **The triage server accepts only its own page.** It has no login, so it listens on loopback and checks two headers: `Origin` stops other websites, and `Host` stops a hostile domain that resolves to this computer (DNS rebinding).
- **The name is playful, the tool is not.** Bugside Manner is a pun, and the logo is a triage tag with the legs and antennae of a bug. A draft with a bug character and jokes on the page was rejected: it looked like a product for children. Engineers use this at work, so the interface stays plain. The logo uses only blue and ink, because the other colors have a meaning.
- **The page draws the investigation.** Every step is already saved with its time, so a case opens with a trace: one line that moves between the case, code, database, logs and health as the agent does. It is the brand, and it is also useful, because it shows where the agent looked, for how long, and what it never checked. Two earlier looks were rejected: a paper tag with a bug character (childish) and a plain admin page (generic).
  - The trace is on deep blue, and the report is on a light sheet below it. On the form the lanes are empty, and sending the message starts them.
  - Motion shows what changed: the form turns into the case, the line grows with the run, and the report appears once. None of it runs when reduced motion is on.
  - Amber and green mean run state and nothing else, and red means something went wrong. Each state also has its own words and icon.
  - The typeface is Mona Sans, wider for headings, with IBM Plex Mono for file paths. The tokens are in `triage/web/app/globals.css`.
- **One read-only login across all schemas, for triage only.** Services still can't read each other's data. Support work needs the whole picture, so the tool gets a separate login that can't write.
- **The triage login is granted table by table.** MySQL can't take one column out of a schema-wide grant, so hiding the password hash means naming what is allowed. The cost is running the script again after a migration adds a table, or a column to a table with a hidden one. The gain is that a new table can't be read until someone grants it. The script stops if a column it must hide is missing, because it may have been renamed.
- **The query time limit is ours, not MySQL's.** `MAX_EXECUTION_TIME` can be raised by a hint inside the query. So the server keeps the time and ends the query with `KILL` from a second connection; closing the first one would leave it running.
- **"Nothing found" and "couldn't look" are different answers.** Docker reports no error when the containers are gone, so an empty result could pass for proof that nothing happened. A search therefore says how many lines it went through and which period they cover for each service, says when there are none at all, and fails when the logs can't be read.
- **Only health checks that passed are hidden.** They are most of the log and say nothing. A failed one is often the best evidence of an outage, so it stays visible, and the agent is told how many were hidden.
- **Logs are searched as they are read, without an index or a log stack.** That fits a local app and needs nothing to be installed. The cost is reading the whole period for each search; a large system would need a source that can search by itself.

- **Evidence is "found", not "verified".** The server can show that a line, request or query exists, not that it proves the cause. The page says only what was checked, so the engineer still reads it.
- **Requests and queries are checked against what the run saw, not by looking again.** Docker logs can be gone a minute later, and the data can change. It also catches an ID the agent made up or copied from the ticket.
- **A report that claims too much is corrected, not thrown away.** When "confirmed" has no evidence that was found, the rest can still help, so the server lowers the confidence and says why. Failing the run would cost the time and money again.
- **What the agent hands in and what is saved are two types.** The agent must fill in every part. A saved report may miss some, so cases from before a part existed still open.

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
