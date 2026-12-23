# 13: Case inbox and engineer verdict

**What to build:** An engineer sees all cases, opens or cancels one, and records whether the report was right.

**Blocked by:** 09 (A complete, checked report)

**Status:** ready-for-agent

**Test at:** S2, S3 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] List shows status, category, confidence, age, time taken and cost; can be filtered
- [ ] A running case can be cancelled
- [ ] Cases left running when the server stops are shown as interrupted, with a retry
- [ ] Verdict is right, partly right or wrong, with the actual cause; it can be edited
- [ ] Typecheck, lint and the full test suite pass
