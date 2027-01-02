# 13: Case inbox and engineer verdict

**What to build:** An engineer sees all cases, opens or cancels one, and records whether the report was right.

**Blocked by:** 09 (A complete, checked report)

**Status:** ready-for-agent

**Test at:** S2, S3 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] "Cases" is in the top bar; the list shows status, category, area, confidence, age, time taken and cost; can be filtered. Area is hidden for an app that lists none
- [ ] A running case can be cancelled
- [ ] Cases left running when the server stops are shown as interrupted, with a retry
- [ ] Verdict is right, partly right or wrong, with the actual cause; it can be edited
- [ ] Typecheck, lint and the full test suite pass
