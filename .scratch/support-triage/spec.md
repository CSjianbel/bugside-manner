# Spec: Bugside Manner

**Status:** ready-for-agent

Design: `docs/plan.md` section 8. Tickets: `issues/`.

## Problem Statement

Support tickets reach engineers vague and non-technical. Before anyone can fix anything, an engineer has to work out who is affected, what really happened and whether it is even a bug. The cause may be code, bad data, an accidental delete, the client's browser or network, an outage or a misunderstanding. That first investigation takes senior time and is different for every app.

## Solution

An engineer pastes the message into a web page. One read-only agent investigates the app's code, database, logs and health, then gives a report: plain summary, category, area of the app, cause with confidence, evidence, what was ruled out, next steps, suggested SQL if data needs fixing, and a draft reply. The engineer reviews it and acts. The tool works on another app by adding one config file.

## User Stories

1. As an engineer, I want to paste a raw client message, so that I don't have to rewrite it first.
2. As an engineer, I want to add the sender's email when I know it, so that the right records are found sooner.
3. As an engineer, I want to see the investigation live, so that I can tell it is working and judge its approach.
4. As an engineer, I want the page to survive a refresh, so that I don't lose a running case.
5. As an engineer, I want a plain summary first, so that I understand the problem in seconds.
6. As an engineer, I want the category of the root cause, so that I know who should handle it.
7. As an engineer, I want to know how sure the report is, so that I know how much to verify.
8. As an engineer, I want evidence I can open myself, so that I don't have to trust the agent.
9. As an engineer, I want to see what was ruled out, so that I don't repeat the work.
10. As an engineer, I want the file, line and a suggested change for a bug, so that I can fix it quickly.
11. As an engineer, I want SQL with a preview, expected row count and rollback, so that I can fix data safely.
12. As an engineer, I want the report to say when the affected rows can't be identified, so that I don't damage good data.
13. As an engineer, I want fixes for damaged data kept separate from the bug that caused it, so that both get done.
14. As an engineer, I want to know whether other clients are affected, so that I can judge urgency.
15. As an engineer, I want deleted records traced to who deleted them and when, so that I restore only the right ones.
16. As an engineer, I want browser, cache and network causes considered, so that I don't hunt for a bug that isn't there.
17. As an engineer, I want a check that would confirm a client-side cause, so that I'm not passing on a guess.
18. As an engineer, I want "this works as designed" as a possible answer, so that misunderstandings are closed quickly.
19. As an engineer, I want outages recognized, so that I respond to the service and not to one ticket.
20. As an engineer, I want simple questions to send when there isn't enough detail, so that the client can answer them.
21. As an engineer, I want to paste the client's answer into the same case, so that earlier work isn't repeated.
22. As an engineer, I want a draft reply in plain language, so that I can respond quickly after checking it.
23. As an engineer, I want hidden instructions in a ticket flagged, so that nobody can steer the tool.
24. As an engineer, I want a warning if a draft reply contains someone else's data, so that I don't leak it.
25. As an engineer, I want proof that the tool can't change data, so that I can point it at a real system.
26. As an engineer, I want to cancel or retry a case, so that a bad run doesn't block me.
27. As an engineer, I want a list of cases with status, time and cost, so that I can see the workload and spend.
28. As an engineer, I want to record whether a report was right, so that quality can be measured.
29. As an engineer, I want to add another app with a config file, so that every app gets the same help.
30. As a client, I want a clear and honest answer, so that I know what is happening.
31. As a task manager user, I want to delete a task, so that my board stays tidy.
32. As a task manager user in a large team, I want to see my newest tasks, so that my work doesn't seem to vanish.
33. As an engineer, I want the report to name the area of the app, so that I can see where problems gather.
34. As a lead, I want a dashboard of causes, areas, verdicts, time and cost, so that I know what to fix first and how far to trust the tool.

## Implementation Decisions

- **One agent**, model `claude-opus-5-6` at medium effort, through the Claude Agent SDK. No sub-agents.
- **Agent SDK options** (checked in the docs on 2026-12-23): `tools: []` removes every built-in tool; `allowedTools` alone does not. Custom tools come from `createSdkMcpServer` and are named `mcp__<server>__<tool>`. `permissionMode: "dontAsk"` denies anything not pre-approved. `settingSources: []` skips settings on disk and every `CLAUDE.md`, including the user-level one (tested in ticket 06). `verbatimPrompts: true` stops `@file` in a ticket from being opened. `outputFormat` with a JSON Schema (draft-07) gives `structured_output`. `maxTurns` and `maxBudgetUsd` limit a run, and the budget can be slightly passed. `resume` continues a session.
- **The server aborts a run** if the session's reported tools differ from the expected list.
- **Two workspaces**, `triage/server` (Express, port 4500) and `triage/web` (Next.js, port 3500), both on loopback.
- **Cases are files** under a git-ignored `runs/` folder: case, steps and report. No extra database.
- **The investigator is a dependency** passed to `createApp(deps)`, like the services do. Tests pass a scripted one.
- **Report fields and category rules** are in `docs/plan.md` section 8. Category is the root cause; fixes are separate.
- **The server checks evidence.** Files, lines and request IDs are verified, and previews of data fixes are run with the read-only login.
- **Database access** uses one `SELECT`-only login over the schemas named in config. The login is the real boundary; query checks only give better messages.
- **App config** is `triage.config.yaml` in the target app's folder. Secrets are referenced by environment variable name, never stored in it.
- **Task delete is a soft delete** with no undo in the UI. Restoring is a support task.
- **Task history** stores before and after values of changed fields, the person, the request ID and the time, in the same transaction as the change.
- **Reuse:** the shared service client already supports delete and the gateway's CORS already allows it. One function loads a task for a caller, so deleted tasks are hidden there. One shared middleware writes the request log line.

## Testing Decisions

A good test checks behavior through a public interface and survives a rewrite of the inside. These boundaries are **already agreed**, so don't ask again:

| Seam | Boundary                                                                        | Catches                                     | Misses                             |
| ---- | ------------------------------------------------------------------------------- | ------------------------------------------- | ---------------------------------- |
| S1   | Task manager HTTP APIs, with Supertest                                          | Delete, history and permission errors       | Browser behavior                   |
| S2   | Web components with a stubbed API, with Testing Library                         | What the user sees and can do               | Real network                       |
| S3   | Triage server HTTP API with a scripted investigator, with Supertest             | Case flow, streaming, report checks, errors | Agent quality                      |
| S4   | Each agent tool, called directly against real files, logs and the test database | Escapes from the read-only limits           | Whether the agent uses tools well  |
| S5   | Scoring against practice tickets kept outside this repo                         | Agent quality                               | Costs money, so run on demand only |

Prior art: S1 in each service's tests, S2 in the web app's tests, and end-to-end tests through the gateway. `npm test` never calls a model.

## Out of Scope

- Running SQL, editing code, opening pull requests or sending replies
- Email, Zendesk, Slack or GitHub as ticket sources
- Login, roles or hosting for the triage page
- Commit and deploy history (first candidate for later)
- Renaming the repository

## Further Notes

- Practice tickets, their setup and expected answers are kept outside this repo. **Don't look for them or open them** while working on the agent, or its instructions will be shaped to fit the answers.
- Never write hints about a specific ticket or bug into the agent's instructions.
- Opus 5.6 requires 30-day data retention. That is fine for made-up data and must be reviewed before any real client app is connected.
