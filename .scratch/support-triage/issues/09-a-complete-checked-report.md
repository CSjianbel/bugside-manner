# 09: A complete, checked report

**What to build:** The report follows `docs/plan.md` section 8: category, area, confidence, evidence, ruled-out causes, next steps and a draft reply. Evidence is checked by the server, not taken on trust.

**Blocked by:** 07 (Investigate using the database), 08 (Investigate using logs and health), 17 (Redesign as a work tool)

**Status:** ready-for-agent

**Test at:** S2, S3 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] All categories supported, with root cause kept separate from fixes
- [ ] The report names the area of the app, chosen from an optional list in `triage.config.yaml`, or "other"; it is left out when the app lists no areas. The task manager's config lists its own
- [ ] The investigation guide covers bugs, data, restores, client environment, outages and expected behavior, with no app-specific hints
- [ ] The server confirms that cited files and lines exist and that cited request IDs were really seen; failures are marked on the report
- [ ] "Confirmed" isn't allowed without at least one verified piece of evidence
- [ ] The facts above the trace gain category, area and confidence; the report leads with the summary and next step, and details are expandable
- [ ] The draft reply is plain, admits uncertainty, and has a copy button
- [ ] Typecheck, lint and the full test suite pass
