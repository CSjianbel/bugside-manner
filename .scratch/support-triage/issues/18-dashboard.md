# 18: Dashboard

**What to build:** An engineer or a lead sees what clients report, how often the tool is right, and what it costs, across all saved cases.

**Blocked by:** 13 (Case inbox and engineer verdict), which adds the case list and the verdicts

**Status:** ready-for-agent

**Test at:** S2, S3 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

The server works out the totals from the saved case files.

- [ ] Mockup shown to the user. **Stop for approval before building**
- [ ] "Dashboard" is in the top bar
- [ ] Cases over time, by category and by area; area is hidden for an app that lists none
- [ ] How often reports were right, partly right or wrong, split by confidence. This answers whether "confirmed" can be trusted
- [ ] Typical time and cost per case, and how many cases ended in failure. A retry overwrites the run before it, so the page says that earlier failures and their cost aren't counted
- [ ] Every figure shows how many cases it is based on; cases without a verdict are counted as such, not as right
- [ ] The period can be changed, and a figure links to the cases behind it
- [ ] Once cases can come from more than one app (14), totals are per app
- [ ] Cases saved before a field existed are shown as "not recorded"
- [ ] With no cases, the page says so and points to the form
- [ ] Made-up cases for a demo are kept apart from real ones, and the page says when it shows them
- [ ] Typecheck, lint and the full test suite pass
