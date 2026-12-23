# 01: Newest tasks stay visible in large teams

**What to build:** In a team with more tasks than one list can return, people always see the newest ones, and are told when older ones are not shown.

**Blocked by:** None (can start immediately)

**Status:** done

**Test at:** S1, S2 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [x] Over the limit, the newest tasks are returned, still in today's display order
- [x] The response says when the list is incomplete, and the board shows it
- [x] Teams under the limit see no change
- [x] API contract docs updated
- [x] Typecheck, lint and the full test suite pass
