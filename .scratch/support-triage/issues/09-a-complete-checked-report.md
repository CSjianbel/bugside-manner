# 09: A complete, checked report

**What to build:** The report follows `docs/plan.md` section 8: category, confidence, evidence, ruled-out causes, next steps and a draft reply. Evidence is checked by the server, not taken on trust.

**Blocked by:** 07 (Investigate using the database), 08 (Investigate using logs and health)

**Status:** ready-for-agent

**Test at:** S2, S3 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] All categories supported, with root cause kept separate from fixes
- [ ] The investigation guide covers bugs, data, restores, client environment, outages and expected behavior, with no app-specific hints
- [ ] The server confirms that cited files and lines exist and that cited request IDs were really seen; failures are marked on the report
- [ ] "Confirmed" isn't allowed without at least one verified piece of evidence
- [ ] The page leads with summary, confidence and next step; details are expandable
- [ ] The draft reply is plain, admits uncertainty, and has a copy button
- [ ] Typecheck, lint and the full test suite pass
