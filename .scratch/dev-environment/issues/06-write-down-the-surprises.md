# 06: Write down what agents keep rediscovering

**What to build:** One short page of Agent SDK surprises, and a `CLAUDE.md` with only what an agent can't find by looking.

**Blocked by:** 01 (Give every test run its own database), 04 (Run the app from any worktree), which edit the same parts of `CLAUDE.md`

**Status:** ready-for-agent

**Test at:** Not tested; every pointer must lead somewhere

**Read first:** `.scratch/dev-environment/spec.md` and `CLAUDE.md`

- [ ] The page lists the surprises named in the spec, each with how it was confirmed, the SDK version and the date
- [ ] `CLAUDE.md` points to it: "Agent SDK surprises: read before changing the agent or its tools"
- [ ] `CLAUDE.md` points to the API contracts: "read section 1 and your service's section"
- [ ] Commands that only repeat the package scripts are gone from `CLAUDE.md`; those with something to know stay
- [ ] Formatting passes
