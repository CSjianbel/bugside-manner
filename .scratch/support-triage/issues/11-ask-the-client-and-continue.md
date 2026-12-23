# 11: Ask the client and continue

**What to build:** When there isn't enough to go on, the report has questions to send. Pasting the answer continues the same case.

**Blocked by:** 09 (A complete, checked report)

**Status:** ready-for-agent

**Test at:** S2, S3 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] At most three questions, answerable by someone non-technical
- [ ] Adding a reply continues with everything learned so far
- [ ] Earlier reports stay visible, with the latest one first
- [ ] If the earlier session can't be resumed, a new run starts from the saved case
- [ ] A reply can't be added while the case is running
- [ ] Typecheck, lint and the full test suite pass
