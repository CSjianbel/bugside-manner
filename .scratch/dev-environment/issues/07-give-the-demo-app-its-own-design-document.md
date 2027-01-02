# 07: Give the demo app its own design document

**What to build:** Triage tickets no longer load the demo app's design, and the other way round.

**Blocked by:** 01 (Give every test run its own database), 04 (Run the app from any worktree), which edit the same sections. Don't run it at the same time as `support-triage` ticket 16

**Status:** ready-for-agent

**Test at:** Not tested; every reference must lead somewhere

**Read first:** `.scratch/dev-environment/spec.md` and `CLAUDE.md`

- [ ] `docs/plan.md` sections 3 to 6 move to their own document; section 7 stays
- [ ] What sections 3 and 6 say about the triage tool stays in the plan
- [ ] The moved sections keep their number in the plan, with one line that says where they went
- [ ] References in code comments, tests and agent files still in use point to the new place
- [ ] Formatting, typecheck and the full test suite pass
