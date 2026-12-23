# Spec: a reliable environment for coding agents

**Status:** ready-for-agent

From the retros on support triage tickets 02 and 06, which ran at the same time in two sessions. The test boundaries below are **proposed**, not agreed yet.

## Problem Statement

I run several coding agents at once, one worktree and one pull request per ticket. Their results aren't reliable enough to merge on:

- **Branches break each other's tests.** Every worktree uses the same test database. A third session ran the tests in both ticket worktrees to check them. That applied ticket 02's migration to the shared database while ticket 06 was testing, and 8 of ticket 06's tests failed. Its agent had to find out why and start its own MySQL to show its branch was fine.
- **Only one branch can run the app.** The stack has a fixed project name and fixed ports, so end-to-end tests wait for whoever has it.
- **The instructions are wrong.** `CLAUDE.md` says `npm test` needs no Docker, but the users, tasks and notify tests stop without the test database.
- **Nobody checks the agent's word.** There is no CI and no git hook. "All tests pass" in a pull request is a claim.
- **No test opens a real browser.** The web tests replace Next's router with a fake, so broken navigation can pass.
- **A solved bug can come back.** The Agent SDK swaps a very large tool result for a preview the agent can't open. The fix covers the code tools only; the database and log tools come next.
- **Agents pay for the same knowledge again.** About 28% of all tool output in ticket 06 was five reads of Agent SDK documentation. Triage tickets also load the demo app's design, which they don't need.

## Solution

Every test run gets its own database, and every worktree can run its own copy of the app. Every pull request is checked by GitHub on a clean machine. Every agent tool has a size limit it can't forget. The few surprising facts about the Agent SDK are written down once, and each design document covers one product.

## User Stories

### Isolated test database

1. As a coding agent, I want each test run to have its own database, so that another branch's migration can't fail my tests.
2. As a coding agent, I want to run tests while another worktree runs its own, so that tickets can go in parallel.
3. As a coding agent, I want one command that starts the database, runs the tests and cleans up, so that I don't have to know the setup.
4. As a coding agent, I want to keep one database up while I rerun a single test file, so that my test loop stays fast.
5. As an engineer, I want the database removed when tests pass, fail or are interrupted, so that containers don't pile up.
6. As an engineer, I want the command to fail when the tests fail, so that a red run never looks green.
7. As an engineer without Docker running, I want a message that says so, so that I don't debug a connection error.
8. As a coding agent, I want `CLAUDE.md` to say what the tests really need, so that I don't plan around a false statement.
9. As a maintainer, I want the services to share one test setup, so that a fix is made once.
10. As a coding agent, I want to create a migration on a database of my own, so that two branches can't mix their schemas.

### Isolated stack

11. As a coding agent, I want to run the whole app from my worktree while another worktree runs its own, so that end-to-end tests don't wait.
12. As a coding agent, I want one command that starts the stack, runs something against it and removes it, so that cleaning up isn't my job.
13. As an engineer, I want `npm run dev` to keep today's ports, so that nothing changes when I run the app myself.
14. As a task manager user, I want opening, closing and deleting a task checked in a real browser, so that broken navigation is caught before I see it.

### Checks on every pull request

15. As the person who merges, I want every pull request checked on a clean machine, so that I don't rely on the agent's word.
16. As the person who merges, I want to see which check failed, so that I know what to send back.
17. As a coding agent, I want CI to run the same commands I run, so that a local pass predicts a CI pass.
18. As the owner of a public repository, I want CI to hold no secrets and have read-only access, so that a pull request from a stranger can't do harm.
19. As the person who pays, I want CI to be unable to call a Claude model, so that a pull request never costs money.
20. As the person who merges, I want merging blocked while checks fail, so that I can't merge a broken branch by mistake.

### Tool result limit

21. As the triage agent, I want every tool result to fit, so that I never think I read something I didn't.
22. As the triage agent, I want to be told when a result was cut, so that I can narrow my request.
23. As a developer adding a tool, I want the limit applied for me, so that I can't forget it.

### Knowledge

24. As a coding agent changing the triage agent, I want the SDK's surprises in one short page, so that I don't rediscover them.
25. As a coding agent, I want to know which facts were tested and on which version, so that I know when to check again.
26. As a coding agent on a triage ticket, I want a design document without the demo app in it, so that I read only what applies.
27. As a coding agent on a demo app ticket, I want the same for the demo app.
28. As a reader following an old reference to a plan section, I want to still find it, so that existing links and comments stay true.

## Implementation Decisions

### Isolated test database

- **A throwaway MySQL per test run**, started by a small wrapper command that takes the command to run. It uses the same MySQL version and init script as the stack, keeps its data in memory and listens on loopback, on a port Docker picks. It was ready in 6 seconds when measured, so one per run is affordable.
- **The root test commands use the wrapper.** For a fast loop, an agent wraps a watch or a shell, and the database lives as long as that does.
- **The wrapper passes a host and port, not a full address.** Each service builds its own address from them, because each has its own login and schema. One shared address can't serve all three, and the separate logins keep the ownership boundary tested.
- **It passes on the exit code** and removes only the container it started, also on Ctrl+C.
- **One shared setup** replaces the three identical copies in the services. Run without a database, it stops and names the wrapper command. It never falls back to a shared database.
- **Creating a migration uses the wrapper too.** Today the main and shadow databases both fall back to the shared one. With that gone, the Compose test database is removed.
- `CLAUDE.md`, the README and the design document are corrected in the same change.

### Isolated stack

- **Host ports and the project name become settings**, with today's values as defaults. The allowed web origin and the web app's API address follow the ports. They are settings and not a Compose override, because Compose adds an override's ports to the default ones. Everything still listens on loopback only.
- **A second wrapper, shaped like the database one:** start an isolated stack on free ports, run a command against it, then remove it with its data and the images it built. Ticket 02's session ran a stack this way, and reports that all 27 end-to-end tests passed twice.
- **It gives the command the gateway address, the web address and the Compose project name.** The end-to-end tests read logs and the database through Compose, so without the project name they would read another stack's.
- **The planned Compose file that publishes MySQL for the triage tool** (support triage ticket 07) follows the same rule.
- **One Playwright test** opens, closes and deletes a task in a real browser. It runs with the end-to-end tests, against the isolated stack.
- The rule in `CLAUDE.md` that only one worktree can run the stack is removed once this works.

### Checks on every pull request

- **GitHub Actions**, on pull requests and on pushes to `main`: install from the lockfile, generate the Prisma clients, then typecheck, lint, formatting and `npm test`. Checks run as separate jobs, so one failure doesn't hide another.
- **Lint accepts unused variables that start with `_`**, as it already does for arguments.
- **CI uses the same wrapper**, not a second way to start MySQL.
- **No secrets and read-only permissions.** Tests already use a fake model API.
- **The end-to-end tests stay out** of the first version, because they need the full stack.
- **Requiring the checks before a merge** is a repository setting that only the owner should change.

### Tool result limit

- **The limit moves to where every agent tool is defined.** A result over 30,000 characters is cut at a line break and ends with a note saying so. The SDK's own cut is at 50,000 characters, and it also has a limit in tokens.
- **Tools keep cutting in their own way first**, because "lines 1 to 80 of 300" helps the agent more than a general note. The shared limit is the safety net.
- Do this before support triage tickets 07 and 08, which add tools.

### Knowledge

- **One page of Agent SDK surprises**, with the version and date tested. It holds only what is not obvious from the docs or the code:
  - a tool result over the limit becomes a preview and a file the agent can't open
  - `@path` in a prompt is replaced by that file's content, even with no tools, unless prompts are sent verbatim
  - turning off setting sources skips settings and `CLAUDE.md` files, but not claude.ai connectors or auto memory (this last part is from the docs and untested)
  - a run can be interrupted, and so report its cost, only with streaming input
  - a report schema adds a `StructuredOutput` tool to the session's tool list
- **One pointer in `CLAUDE.md`**: "Agent SDK surprises: read before changing the agent or its tools."
- **A second pointer in `CLAUDE.md`**, for the API contracts: "read section 1 and your service's section". The whole document is about 3,200 words.
- **`CLAUDE.md` drops commands that only repeat the package scripts** and keeps those with something to know, such as what they need running.
- **The demo app's design (plan sections 3 to 6) moves to its own document.** Section 7 stays, because it covers the triage tests too, and so do the sentences about the triage tool in sections 3 and 6. The plan keeps the moved section numbers, each with one line saying where it went, so nothing is renumbered. References in code comments, tests and agent files that are still in use are updated.

## Testing Decisions

A good test checks what a person or agent can observe, and survives a rewrite of the inside. Three boundaries, two of them new:

| Seam | Boundary                                                                                 | Catches                                                     | Misses                           |
| ---- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------- | -------------------------------- |
| S4   | Each agent tool, called directly (already agreed in the support triage spec)             | A result that is too large, or cut without saying so        | Changes in the SDK's limit       |
| E1   | The database and stack commands, run as real processes with a small command inside (new) | Wrong exit code, leftover containers, two runs that collide | How GitHub's machines behave     |
| E2   | The web app in a real browser against the running stack (new)                            | Broken navigation and real requests                         | Browsers other than the one used |

- **E1 covers:** the exit code is passed on; the container is gone after a pass, a failure and an interrupt; two runs at once both work, for the database and for the stack; a missing Docker gives a clear message.
- **Tests that start a real process allow for a slow first start.** One triage test failed this way on a busy computer, and CI machines always start cold.
- **CI is tested by using it.** Its own pull request must show a passing run, and a failing one from a deliberate break that is then reverted.
- **Documents aren't tested**, except that every reference to a moved section must still lead somewhere.
- **Prior art:** the triage server's tests run the real SDK against a fake local API, which is the same idea as E1: the real thing, with a safe stand-in at the edge.

## Out of Scope

- **Removing the build swarm's agents.** The retro suggested it, but the build comparison plan may run the structured swarm again, and their descriptions cost only about 200 words per session.
- End-to-end tests in CI, deployment and scheduled runs
- Pre-commit hooks. CI covers the same checks and can't be skipped by accident.
- A coding standards file. The review agents caught the real bugs without one.
- Running two copies of the triage page. It keeps its fixed ports, because its server only accepts requests from its own page.
- More browser tests than the one above
- Anyone's personal, computer-wide Claude settings

## Further Notes

- **Suggested order:** test database, then CI, which needs it, then the isolated stack and its browser test. The tool limit can go in parallel. The documents come last.
- **Merge pull requests 1 and 2 (support triage tickets 02 and 06) before starting.** The browser test deletes a task, which is in 1. The tool limit and the SDK page build on 2. Both edit the plan, and 2 edits `CLAUDE.md` next to a line this work corrects.
- **Until pull request 1 is merged, one tasks test fails on every other branch** that uses the shared test database, because ticket 02's migration is still in it.
- **Moving the demo app's design overlaps with ticket 16** (rename to Bugside Manner), which edits the same documents. Don't run them at the same time.
- The build comparison uses port 3307, but from an older starting commit, so these changes don't affect it.
- Measurements come from single runs on one computer: the end-to-end result from the ticket 02 session, the rest from ticket 06.
