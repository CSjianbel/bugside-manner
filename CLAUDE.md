# CLAUDE.md

Rules for working in this repository. The detailed design is in `docs/plan.md`.

## Project

An AI agent swarm that triages bug reports for a microservices app. It reproduces each bug, traces it across services, finds the root cause and proposes a tested fix for a human to approve. It must work on other apps by changing only a config file. This is a portfolio project.

## Stack

- TypeScript everywhere, npm workspaces, Node 22
- Demo app: Next.js front end; Express gateway and services (users, tasks, notify)
- Database: one MySQL server, one schema and one login per service, Prisma
- Tests: Vitest and Supertest
- Swarm: Claude Agent SDK
- Dashboard: a separate Next.js app
- Local run: Docker Compose with hot reload

## How to work

- Do one phase at a time (phases are listed in `docs/plan.md`). At the end of each phase, run the tests, summarize what changed and **stop**.
- Major design changes go into `docs/plan.md` first and need approval.
- Explain key design decisions briefly, so they can be defended in an interview.
- **Never plant bugs or write an answer key** in this repository. That happens outside it.

## Demo app rules (`apps/task-manager/`)

- Business logic lives in the Express services, not in Next.js API routes or server actions.
- Services talk over REST and never read each other's schemas. Each service connects with its own MySQL login, which has access only to its own schema.
- The gateway assigns a request ID that is passed to every service and included in every structured log line. Use the shared HTTP client so the ID is passed along automatically.
- Only `web` and `gateway` publish ports to the host.
- Use made-up data only: fictional names, `@example.test` emails.
- Every container has a health check; services expose `/health` and `/ready`.

## Swarm rules (`swarm/`)

- Agents: coordinator, reproducer, investigator, fixer, reviewer.
- The investigator is read-only. The fixer edits a separate copy or branch and never pushes or merges. The reproducer and reviewer use the test database only.
- Enforce these limits with tool permissions and container mounts, not only prompts.
- `swarm/` never imports from `apps/`. It learns about an app only through that app's `swarm.config.yaml`. Don't hardcode app names, paths or service names in `swarm/`.
- Record time and token cost per run, and keep the single-agent mode working for comparison.

## Commands

Run from the repo root unless noted.

```bash
npm install                 # install all workspaces
npm run prisma:generate     # generate Prisma clients (needed before typecheck/tests on the host)
npm run typecheck           # tsc in every workspace
npm run lint                # ESLint
npm run format              # Prettier
npm test                    # unit + service tests (no Docker needed)
npm run dev                 # docker compose up --build (apps/task-manager)
npm run test:e2e            # end-to-end tests; needs the stack running
npm run down                # stop the stack
```

In `apps/task-manager/`:

```bash
docker compose logs -f users                  # follow one service's logs
docker compose logs --no-log-prefix | grep <requestId>   # trace one request
docker compose exec mysql mysql -uroot -p     # DB shell (MySQL is not published to the host)
docker compose --profile test up -d mysql-test   # start the throwaway test DB
docker compose down -v                        # stop and wipe the dev database
```

## Code conventions

- Each service builds its Express app in `src/app.ts` (`createApp(deps)`) and starts it in `src/index.ts`. Tests call `createApp` with fakes through Supertest.
- Call other services only through `createServiceClient` from `@task-manager/shared`, which forwards the request ID and user ID.
- Throw `HttpError(status, code, message)` for expected errors. The shared error handler returns `{ error: { code, message, requestId } }`.
- Prisma 7: the connection URL is in `prisma.config.ts`, the client is generated to `src/generated/prisma` (gitignored), and `src/db.ts` connects through the MariaDB adapter.
- After changing a `package.json`, rebuild the containers with `docker compose up --build`.
