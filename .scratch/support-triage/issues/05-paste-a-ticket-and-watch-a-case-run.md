# 05: Paste a ticket and watch a case run

**What to build:** On the triage web page, an engineer pastes a message, optionally adds the sender's email, and sees live steps followed by a report. A scripted investigator stands in for the agent.

**Blocked by:** None (can start immediately)

**Status:** done

**Test at:** S2, S3 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [x] New server and web workspaces under `triage/`, included in the root scripts, listening on loopback only
- [x] Submitting opens a case page with its own URL; steps appear live and survive a refresh
- [x] The case, steps and report are saved to disk outside git
- [x] Empty and oversized tickets are refused with a clear message
- [x] A failed run shows what went wrong and offers a retry
- [x] Requests from other websites are refused
- [x] The investigator is passed in, so tests never call a model
- [x] Typecheck, lint and the full test suite pass
