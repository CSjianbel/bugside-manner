# 01: Give every test run its own database

**What to build:** One command starts a throwaway MySQL, runs the tests against it and removes it, so branches can't break each other's tests.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Test at:** E1 (agreed in the spec)

**Read first:** `.scratch/dev-environment/spec.md` and `CLAUDE.md`

- [ ] A wrapper command starts MySQL on a free loopback port, runs the command it is given and passes on its exit code
- [ ] Its container is removed after a pass, a failure and Ctrl+C; no other container is touched
- [ ] Two runs at once, from two worktrees, both pass
- [ ] Without Docker running, it says so in one clear message
- [ ] The wrapper passes host and port; each service builds its own address with its own login and schema
- [ ] The root test commands use it, and one shared setup replaces the three copies in the services
- [ ] Creating a migration uses it too, for the main and the shadow database; the Compose test database is removed
- [ ] `CLAUDE.md`, the README and `docs/plan.md` say what the tests really need
- [ ] Typecheck, lint and the full test suite pass
