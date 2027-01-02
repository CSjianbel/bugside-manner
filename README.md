# Bugside Manner

A first line of support for any app. The name is a pun on "bedside manner": your app is the patient, and the tool examines it calmly and explains what it found in plain words.

Paste a client's message, however vague, and an AI agent investigates the app without being able to change it. It reports the cause, the evidence, what to do next and, if data needs fixing, SQL for an engineer to review and run.

It is **being built**. So far the agent investigates by reading the app's source code, database and logs, and by checking its health. The server then checks that the evidence it cites exists. SQL for data fixes comes next. Its first target, a team task manager, is up and running. See [`docs/plan.md`](docs/plan.md) for the design.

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

## Run Bugside Manner

You need a Claude sign-in. If you use Claude Code with a paid plan, you already have one. Otherwise create an API key in the [Claude Console](https://platform.claude.com/) and set it first with `export ANTHROPIC_API_KEY=your-api-key`.

```bash
npm run triage:db    # needs Docker, and the app to have been started once
npm run dev:triage   # open http://localhost:3500
```

`triage:db` publishes the app's MySQL on `127.0.0.1:3307` and creates a login for the agent that can only read, and can't read password hashes. Run it again after a migration that adds a table or a column, and after `npm run dev`, which stops publishing MySQL. Without it the agent still reads the code and logs, and the case shows that the database couldn't be reached.

- **Each case uses your plan's limits, or costs money with an API key.** If the key is set, it is used even when you have a plan. A run stops at 60 turns, about $2 or 10 minutes, whichever comes first. What it used is saved with the case.
- The Agent SDK doesn't read `.env` files, so the key has to be in the environment.
- A plan covers your own use only ([how plans count it](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)). Anthropic doesn't allow a product to run other people's requests on it, so a hosted version needs an API key.
- Bedrock, Vertex and Foundry also work. See the [Agent SDK quickstart](https://code.claude.com/docs/en/agent-sdk/quickstart) (checked 2026-12-23).

The agent also searches the logs of the app's containers, running or stopped. Removing the containers (`npm run down`) or rebuilding them deletes their logs, so investigate first.

The page and its server (port 4500) listen on this computer only. Each case is saved in `triage/runs/<case-id>/`, which git ignores.

The app to investigate is described by a config file, [`apps/task-manager/triage.config.yaml`](apps/task-manager/triage.config.yaml) by default. To use another one, set `TRIAGE_CONFIG` to its full path. The agent can only read what is named there: the `source` folder, the database behind a variable, the logs (a Docker Compose project or a file) and the addresses that show the app's health. It can also list the areas of the app, so that each report names one. The variable holds the connection URL (`TRIAGE_DATABASE_URL` for the task manager). A database on another computer needs TLS.

## Seed demo data

```bash
npm run seed   # needs the stack running; made-up users, one team, three tasks
```

Log in at http://localhost:3000/login as `ada.seed@example.test` (also `ben.seed@` and `cleo.seed@`), password `correct-horse-battery`.

## Test

```bash
npm run prisma:generate   # once, so type checks and tests can see the Prisma clients
npm test                  # unit and service tests; needs Docker running
npm run test:services     # shared + the four services only
npm run test:triage       # the triage server and page only; needs Docker running
npm run test:e2e          # end-to-end tests against the running stack
```

`npm test`, `npm run test:services` and `npm run test:triage` start a throwaway MySQL in Docker, run the tests against it and remove it. They don't need the stack and don't touch its data. To run something else against a database like that, put it after `npm run with-test-db --`.

GitHub runs the typecheck, lint, formatting and `npm test` on every pull request.

## Status

- [x] Phase 1: skeleton, Docker Compose, health checks, request-ID logging, DB isolation
- [x] Phase 2: demo app features (users, teams, tasks, notifications, UI), built by a swarm of Claude Code agents (see [`docs/build-swarm.md`](docs/build-swarm.md))
- [ ] Bugside Manner, the triage tool: see [`docs/plan.md`](docs/plan.md) section 8 and the tickets in `.scratch/support-triage/issues/`
