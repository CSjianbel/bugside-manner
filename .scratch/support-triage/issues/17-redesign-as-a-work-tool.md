# 17: Redesign as a work tool

**What to build:** Bugside Manner looks like software a company uses every day: plain, dense enough to work in, and led by the facts of the case.

**Blocked by:** 16 (Rename to Bugside Manner), which changes the same page

**Status:** ready-for-agent

**Test at:** S2 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

Do it before 09 to 13, so their screens are built in the new look.

## Direction

- **Keep:** the name, the logo, the rule that amber and green mean run state only and red means something went wrong, and everything the page does today.
- **Drop:** the paper tag, the large pastel half, the oversized type. No character and no jokes.
- **Look:** neutral surfaces, one accent color, smaller type and a denser layout.
- **Shell:** a sidebar with the product name and the places that exist. It has room for Cases (13) and Dashboard (18), but shows no link before its page is built.
- **Case page:** a slim facts bar at the top shows status, start time, time taken and cost; 09 adds category, area and confidence. Right under it, the report comes first, starting with its summary. The client's message is in a side panel, and still clearly the client's words.

## Design first

- [ ] Mockups of the form, a running case and a finished case are shown to the user, and the look in `docs/plan.md` section 10 is updated. **Stop for approval before building**

## Page

- [ ] The form, running, finished, failed, lost-connection and not-found states use the new look
- [ ] The facts bar shows status, start time, time taken and, when it is known, the cost as an estimate
- [ ] The state of a run is never shown by color alone
- [ ] Text contrast is at least 4.5:1, focus is visible, and nothing overflows at 375 px wide
- [ ] Nothing moves when reduced motion is on
- [ ] Component tests cover the facts bar; existing behavior tests still pass
- [ ] Typecheck, lint and the full test suite pass
