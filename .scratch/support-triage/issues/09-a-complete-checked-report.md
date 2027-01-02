# 09: A complete, checked report

**What to build:** The report follows `docs/plan.md` section 8: category, area, confidence, evidence, ruled-out causes, next steps and a draft reply. Evidence is checked by the server, not taken on trust.

**Blocked by:** 07 (Investigate using the database), 08 (Investigate using logs and health), 17 (Redesign as a work tool)

**Status:** done

**Test at:** S2, S3 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [x] All categories supported, with root cause kept separate from fixes
- [x] The report names the area of the app, chosen from an optional list in `triage.config.yaml`, or "other"; it is left out when the app lists no areas. The task manager's config lists its own
- [x] The investigation guide covers bugs, data, restores, client environment, outages and expected behavior, with no app-specific hints
- [x] The server confirms that cited files and lines exist and that cited request IDs were really seen; failures are marked on the report
- [x] "Confirmed" isn't allowed without at least one verified piece of evidence
- [x] The facts above the trace gain category, area and confidence; the report leads with the summary and next step, and details are expandable
- [x] The draft reply is plain, admits uncertainty, and has a copy button
- [x] Typecheck, lint and the full test suite pass

**Decided while building**

- The report also has severity, client impact and a code fix, which are in `docs/plan.md` section 8 but in no ticket.
- Queries are checked too: a cited query must have run without an error in the same run. Otherwise a problem proven by data alone could never be "confirmed".
- "Confirmed" without evidence that was found is lowered to "likely", and the page says so.
- Reports saved before this ticket still open, with "Not recorded" for the category and confidence.
