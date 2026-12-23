# 01: Newest tasks stay visible in large teams

**What to build:** In a team with more tasks than one list can return, people always see the newest ones, and are told when older ones are not shown.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Test at:** S1, S2 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] Over the limit, the newest tasks are returned, still in today's display order
- [ ] The response says when the list is incomplete, and the board shows it
- [ ] Teams under the limit see no change
- [ ] API contract docs updated
- [ ] Typecheck, lint and the full test suite pass
