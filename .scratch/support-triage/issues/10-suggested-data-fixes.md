# 10: Suggested data fixes

**What to build:** When data needs correcting, the report gives SQL an engineer can review and run safely.

**Blocked by:** 09 (A complete, checked report)

**Status:** ready-for-agent

**Test at:** S2, S3, S4 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] Includes preview, expected rows, fix in a transaction, rollback, verification and warnings
- [ ] The server runs the preview with the read-only login and flags a row count that doesn't match
- [ ] Fixes with no `WHERE`, schema changes, or tables outside the config are blocked from display, with the reason shown
- [ ] The page states that nothing has been run; there is no run button
- [ ] When affected rows can't be identified for certain, the report says so instead of guessing
- [ ] Typecheck, lint and the full test suite pass
