# 16: Rename to Bugside Manner

**What to build:** The triage tool is called Bugside Manner everywhere a person reads its name, and its page and docs fit that name.

**Blocked by:** 06 (Investigate using the app's code), which is changing the same page and docs

**Status:** ready-for-agent

**Test at:** S2 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

Best done before 09 to 13, so their new screens are built in the new theme.

## Theme

The name is a pun on "bedside manner": the app is the patient, and the tool examines it calmly and explains what it found in plain words. Build on the paper triage tag; don't start over.

- **Keep:** the tag, the scrubs blue, the client's words in their own typeface, and the color rules (amber and green mean run state only, red means something went wrong).
- **Add:** a small bug character as the patient, drawn as inline SVG. It is in the logo and icon, and has a pose for the empty form, a running case, a finished report and the not-found page.
- **Voice:** calm and kind, with a light joke at most once per screen. No jokes in errors, failed runs, the report or anything meant for the client. Buttons and field labels stay plain ("Investigate", "Retry").
- **Don't imply the cause is always a bug.** It may be bad data, an outage or a misunderstanding, so a finished case must not look like "bug found".

## Design first

- [ ] The theme decision in `docs/plan.md` section 10 is updated, and screenshots of a draft form page and case page are shown to the user. **Stop for approval before building the rest**

## Page

- [ ] The header, browser tab titles, page description and icon use the new name and mark; the icon is readable at 16 px
- [ ] The form, running, finished, failed and not-found states follow the theme above
- [ ] The bug is decorative: hidden from screen readers, and still when reduced motion is on
- [ ] Text contrast is at least 4.5:1, and nothing overflows at 375 px wide
- [ ] Component tests cover the new name in the header; existing behavior tests still pass

## Docs and names

- [ ] `README.md`: new title, an intro that explains the name in one line, and the "Run the triage page" and "Status" sections
- [ ] `docs/plan.md`: title, goal, and this ticket added to the build order in section 9
- [ ] `CLAUDE.md`, `docs/build-swarm.md`, `docs/agents/` and the spec's title use the new name where they mean the product
- [ ] The root `package.json` name is `bugside-manner`, and the lockfile matches
- [ ] A search for `support triage` and `bug-triage-swarm` finds only the paths kept below and history

## Not changing

These are paths or describe what the code does, and renaming them would break open worktrees and links for no gain:

- the `triage/` folder, the `@triage/*` packages, `triage.config.yaml` and the `dev:triage` and `test:triage` scripts
- `.scratch/support-triage/`
- the local `bug-triage-swarm` folder and `../bug-triage-swarm-worktrees/`
- the demo app, which is a separate product
- "triage" as the word for the activity

## Done when

- [ ] Typecheck, lint and the full test suite pass
