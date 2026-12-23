# bug-triage-swarm

A first line of support for any app. Paste a client's message, however vague, and an AI agent investigates the app without being able to change it. It reports the cause, the evidence, what to do next and, if data needs fixing, SQL for an engineer to review and run.

The triage tool is **being built**. Its page works from pasted message to report, but a script stands in for the agent, so nothing is investigated yet. Its first target, a team task manager, is complete. See [`docs/plan.md`](docs/plan.md) for the design.

## Demo app

```
web (Next.js) ─► gateway (Express) ─┬─► users   ─► MySQL users_db
     :3000           :4000          ├─► tasks   ─► MySQL tasks_db
                                    └─► notify  ─► MySQL notify_db
```

- Each service owns its schema and has its own MySQL login, which can't access other schemas.
- The gateway assigns a request ID that every service logs, so one request can be followed through the whole system.
- Only `web` and `gateway` are reachable from the host.

## Run it

Requirements: Node 22 and Docker Desktop.

```bash
npm install
npm run dev          # builds and starts the stack, then follows the logs
```

- Web: http://localhost:3000
- Gateway readiness: http://localhost:4000/ready

## Run the triage page

```bash
npm run dev:triage   # needs no Docker; open http://localhost:3500
```

The page and its server (port 4500) listen on this computer only. Each case is saved in `triage/runs/<case-id>/`, which git ignores. Set `TRIAGE_RUNS_DIR` to save them elsewhere.

## Seed demo data

```bash
npm run seed   # needs the stack running; made-up users, one team, three tasks
```

Log in at http://localhost:3000/login as `ada.seed@example.test` (also `ben.seed@` and `cleo.seed@`), password `correct-horse-battery`.

## Test

```bash
npm run prisma:generate   # once, so type checks and tests can see the Prisma clients
npm test                  # unit and service tests
npm run test:services     # shared + the four services only
npm run test:triage       # the triage server and page only
npm run test:e2e          # end-to-end tests against the running stack
```

## Status

- [x] Phase 1: skeleton, Docker Compose, health checks, request-ID logging, DB isolation
- [x] Phase 2: demo app features (users, teams, tasks, notifications, UI), built by a swarm of Claude Code agents (see [`docs/build-swarm.md`](docs/build-swarm.md))
- [ ] Support triage tool: see [`docs/plan.md`](docs/plan.md) section 8 and the tickets in `.scratch/support-triage/issues/`
