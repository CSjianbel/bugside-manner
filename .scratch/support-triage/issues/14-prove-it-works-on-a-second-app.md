# 14: Prove it works on a second app

**What to build:** The same tool investigates a small, different app by adding only a config file.

**Blocked by:** 10 (Suggested data fixes)

**Status:** ready-for-agent

**Test at:** S3, S4 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] A small sample app with a different structure, one database and file-based logs
- [ ] No changes to `triage/` source beyond genuine gaps, each listed in the notes
- [ ] The engineer picks the app when submitting
- [ ] One case can never read another app's files, logs or data
- [ ] A short guide explains how to add an app
- [ ] Typecheck, lint and the full test suite pass
