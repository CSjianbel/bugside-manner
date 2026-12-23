# 15: Measure, tune and write it up

**What to build:** A documented baseline, improvements backed by scores, and an honest write-up.

**Blocked by:** 12 (Treat ticket text as untrusted), 14 (Prove it works on a second app), L5 (Held-out cases) in `triage-lab`

**Status:** ready-for-agent

**Test at:** S5 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

This is the only ticket whose session may see practice results. It must never open the held-out cases.

- [ ] Baseline over several runs per case, showing the spread; budget approved by the user first
- [ ] One change at a time, kept only if practice scores improve
- [ ] Held-out set scored before and after tuning; only totals shown to the tuning session
- [ ] No case-specific hints in the agent's instructions
- [ ] Pass mark and run limits set from the results
- [ ] README and case study cover results, cost, failures and limits
- [ ] Typecheck, lint and the full test suite pass
