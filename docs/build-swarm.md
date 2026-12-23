# Build swarm workflow

How the demo app is built by a swarm of Claude Code agents. It built the app that the support triage tool will investigate. The triage tool itself is a single agent, not a swarm (see `docs/plan.md` section 8).

## Shape

```
orchestrator (main Claude Code session)
 ├─ contract-keeper        writes the API contracts before anyone builds
 ├─ team leads, run in parallel, each a headless Claude Code session in its own worktree
 │   ├─ users     ┐
 │   ├─ tasks     │  each lead runs its own subagents:
 │   ├─ notify    │    qa-engineer → junior-engineer → senior-engineer → qa-engineer
 │   ├─ gateway   │    + security-reviewer at the end
 │   └─ web       ┘    + ux-reviewer (web only)
 └─ integrator             merges the branches, fixes the seams, runs full-flow tests
```

Agent definitions live in `.claude/agents/`, team briefs in `build-swarm/teams/`, the lead's instructions in `build-swarm/lead-prompt.md`.

Every role runs on Claude Opus 5.6 (`claude-opus-5-6`) at medium effort. Subagents set this in `.claude/agents/`; leads take it from `SWARM_MODEL` and `SWARM_EFFORT` in `run.sh` and `resume.sh`. The run that built the demo app (`20261215-050352`) used Claude Sonnet 5.5 at medium effort.

## Roles

| Role              | Scope                | Writes code?         | Job                                                                                    |
| ----------------- | -------------------- | -------------------- | -------------------------------------------------------------------------------------- |
| contract-keeper   | shared               | contracts only       | Exact request/response schemas (zod) and `docs/contracts.md`; rules on change requests |
| team lead         | per team             | no                   | Splits the brief into slices, runs the loop, commits, reports                          |
| qa-engineer       | per team             | tests only           | Writes tests from the contract **before** the code; verifies after review              |
| junior-engineer   | per team             | yes                  | Implements until QA's tests pass; can't weaken them                                    |
| senior-engineer   | per team             | no (read-only tools) | Reviews correctness, rules, DB design, logging                                         |
| ux-reviewer       | web                  | no (read-only tools) | Visual design, motion, copy, accessibility, "doesn't look AI-made"                     |
| security-reviewer | per team, at the end | no (read-only tools) | Authorization between services, auth, input, data exposure                             |
| integrator        | shared               | yes                  | Merges, platform files, full-flow end-to-end tests                                     |

## The loop, for each slice

```
QA writes failing tests from the contract
  → junior implements until tests + typecheck + lint pass
  → senior reviews        CHANGES REQUIRED → back to junior
  → (web) UX reviews      CHANGES REQUIRED → back to junior
  → QA verifies + edge cases     FAIL → back to junior
  → max 3 rounds, then record it as blocked and move on
  → lead commits the slice
```

Then: security review of the whole folder, a final check and a report.

## Why it's built this way

- **QA writes tests first, from the contract.** If the coder writes its own tests, a misunderstanding ends up in the code and the test alike, so the test passes anyway. Tests written from the contract check what was _asked for_.
- **Teams talk through contracts, not chat.** Tasks doesn't need users to be finished; it builds against the users contract and fakes users in its tests. That's what lets five teams run at once without waiting. Gaps go to `contract-requests.md`, and the team continues on a stated assumption.
- **Limits are enforced, not requested.**
  - Each lead runs with `--permission-mode dontAsk` and a generated settings file. It can edit only its own folder and the mailbox. It can't install packages, push, merge, rewrite history or run Docker.
  - The reviewers' agent definitions don't include edit tools at all.
- **Round limits.** Reviewer agents can keep finding small issues forever. Each slice gets three rounds; anything still failing is recorded as blocked rather than looping.
- **Branch per team, integrator at the end.** Each team passing its own tests proves its piece works alone. The integrator's full-flow tests prove the pieces work together.
- **Packages pre-installed by the platform role.** Five teams editing `package-lock.json` at once would conflict, so the dependencies were added before launch.
- **No AI attribution.** The repo's `.claude/settings.json` and each lead's settings turn commit attribution off, and every prompt says so.

## Running it

```bash
# 1. test DB up (the teams' integration tests use it)
docker compose -f apps/task-manager/docker-compose.yml --profile test up -d --wait mysql-test

# 2. launch all five leads (or name some: build-swarm/run.sh users tasks)
build-swarm/run.sh

# 3. watch progress, commits and cost
build-swarm/status.sh
```

Each run writes to `build-swarm/runs/<run-id>/` (gitignored):

- `<team>.log.jsonl`: the lead's full event stream; its last `result` event has duration, turns and cost
- `mailbox/<team>/status.md` and `report.md`
- `mailbox/contract-requests.md`

Worktrees are created next to the repo, in `../bug-triage-swarm-worktrees/<team>`, on branches `build/<team>`.
