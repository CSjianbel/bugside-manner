# 04: Run the app from any worktree

**What to build:** Two worktrees can each run the whole app and its end-to-end tests at the same time.

**Blocked by:** 01 (Give every test run its own database)

**Status:** ready-for-agent

**Test at:** E1 (agreed in the spec)

**Read first:** `.scratch/dev-environment/spec.md` and `CLAUDE.md`

- [ ] Host ports and the Compose project name are settings; `npm run dev` keeps today's values
- [ ] The allowed web origin and the web app's API address follow the ports; everything still listens on loopback only
- [ ] A wrapper starts an isolated stack on free ports, runs a command against it, then removes it with its data and images
- [ ] It gives the command the gateway address, the web address and the project name, so the tests never read another stack's logs or data
- [ ] The end-to-end tests pass on two isolated stacks at once
- [ ] The rule in `CLAUDE.md` that only one worktree can run the stack is removed
- [ ] Typecheck, lint and the full test suite pass
