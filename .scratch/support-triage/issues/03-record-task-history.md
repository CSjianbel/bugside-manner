# 03: Record task history

**What to build:** Every change to a task leaves a permanent record of what changed, from what, to what, by whom, and under which request ID.

**Blocked by:** 02 (Delete a task)

**Status:** ready-for-agent

**Test at:** S1 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] Create, edit, status change, assign, unassign and delete each write one entry
- [ ] Entries hold before and after values for changed fields only
- [ ] The change and its entry are saved together or not at all
- [ ] A request that changes nothing writes nothing
- [ ] Not exposed through any API
- [ ] Typecheck, lint and the full test suite pass
