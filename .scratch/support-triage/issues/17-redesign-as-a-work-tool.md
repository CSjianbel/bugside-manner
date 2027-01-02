# 17: Redesign as a work tool

**What to build:** Bugside Manner looks modern and professional, with a brand of its own. Its center is a live trace of the investigation.

**Blocked by:** 16 (Rename to Bugside Manner), which changes the same page

**Status:** ready-for-agent

**Test at:** S2, S3 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md`, `CLAUDE.md` and the look in `docs/plan.md` section 10

Do it before 09 to 13, so their screens are built in the new look. The page will also be shown in write-ups and videos.

## Direction

- **Keep:** the name, the logo, the rule that amber and green mean run state only and red means something went wrong, and everything the page does today.
- **Drop:** the paper tag and the large pastel half. No character and no jokes.
- **Trace:** one line across five lanes (case, code, database, logs, health), drawn from the saved steps and their times.
- **Case page:** status, time, facts and the trace on top; the report on a light sheet below, with the client's message beside it. 09 adds category, area and confidence to the facts.
- **Navigation:** a top bar. Cases (13) and Dashboard (18) join it when they are built.

## Design first

- [ ] A prototype of the form and a case is shown to the user, and the look in `docs/plan.md` section 10 is updated. **Stop for approval before building**

## Server

- [ ] Each step records its source: case, code, database, logs or health. Each tool names its own, so nothing is guessed from the text
- [ ] Cases saved before this still open, without a trace

## Page

- [ ] The trace grows while a case runs and shows the whole run when it ends; the steps stay available as text
- [ ] Pointing at a step highlights it in the trace, and the other way round
- [ ] The form, running, finished, failed, lost-connection and not-found states use the new look
- [ ] The facts show start time, number of steps and, when it is known, the cost as an estimate
- [ ] Going from the form to the case is one animated change; browsers without support for it just switch
- [ ] The state of a run is never shown by color alone
- [ ] Text contrast is at least 4.5:1, focus is visible, and nothing overflows at 375 px wide
- [ ] Nothing moves when reduced motion is on
- [ ] Component tests cover the trace and the facts; existing behavior tests still pass
- [ ] Typecheck, lint and the full test suite pass
