# 02: Delete a task

**What to build:** A team member can delete a task from its sheet after confirming. It disappears for everyone, but the row is kept with who deleted it and when.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Test at:** S1, S2, end-to-end (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] Any member of the task's team can delete it; anyone else gets the same 404 as for an unknown task
- [ ] A deleted task is absent from lists, and reading, editing, assigning or deleting it returns 404
- [ ] Deletion time and person are stored; nothing else on the row changes
- [ ] The board asks for confirmation and handles a failed delete
- [ ] Opening an old notification for a deleted task shows a clear message
- [ ] There is deliberately no restore button; the docs say so
- [ ] Typecheck, lint and the full test suite pass
