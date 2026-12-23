# 05: Paste a ticket and watch a case run

**What to build:** On the triage web page, an engineer pastes a message, optionally adds the sender's email, and sees live steps followed by a report. A scripted investigator stands in for the agent.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Test at:** S2, S3 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] New server and web workspaces under `triage/`, included in the root scripts, listening on loopback only
- [ ] Submitting opens a case page with its own URL; steps appear live and survive a refresh
- [ ] The case, steps and report are saved to disk outside git
- [ ] Empty and oversized tickets are refused with a clear message
- [ ] A failed run shows what went wrong and offers a retry
- [ ] Requests from other websites are refused
- [ ] The investigator is passed in, so tests never call a model
- [ ] Typecheck, lint and the full test suite pass
