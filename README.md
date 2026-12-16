# bug-triage-swarm

An AI agent swarm that triages bug reports for a microservices app: it reproduces the bug, traces it across services, finds the root cause and proposes a tested fix for a human to approve.

This repository currently contains the **demo target app**, a team task manager, which the swarm will later be tested against. See [`docs/plan.md`](docs/plan.md) for the design and build phases.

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
npm run test:e2e          # end-to-end tests against the running stack
```

## Status

- [x] Phase 1: skeleton, Docker Compose, health checks, request-ID logging, DB isolation
- [x] Phase 2: demo app features (users, teams, tasks, notifications, UI), built by a swarm of Claude Code agents (see [`docs/build-swarm.md`](docs/build-swarm.md))
- [ ] Phase 3+: the triage swarm, dashboard, GitHub Issues pickup
