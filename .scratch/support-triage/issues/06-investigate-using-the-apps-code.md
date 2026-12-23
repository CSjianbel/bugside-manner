# 06: Investigate using the app's code

**What to build:** A real agent answers a pasted ticket by reading the target app's source, chosen by a config file, with real code references in the report.

**Blocked by:** 05 (Paste a ticket and watch a case run)

**Status:** ready-for-agent

**Test at:** S3, S4 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] `triage.config.yaml` is validated at startup, with errors that name the bad field
- [ ] The agent can get an app overview, search code and read files, and has no other tools
- [ ] A session that reports any unexpected tool is aborted
- [ ] Paths outside the source folder are refused, including `..`, absolute paths and symlinks; so are `.env` files
- [ ] The engineer's own Claude settings and `CLAUDE.md` files are confirmed not to be loaded
- [ ] Turn, spend and time limits each stop the run with a clear message
- [ ] The report matches a fixed schema; a run that can't produce one is shown as failed
- [ ] README explains how to sign in, checked against current Agent SDK docs
- [ ] No app-specific names in `triage/`, enforced by a test
- [ ] Typecheck, lint and the full test suite pass
