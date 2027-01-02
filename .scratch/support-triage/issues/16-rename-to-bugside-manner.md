# 16: Rename to Bugside Manner

**What to build:** The triage tool is called Bugside Manner everywhere a person reads its name, with a logo and icon of its own.

**Blocked by:** 06 (Investigate using the app's code), which is changing the same page and docs

**Status:** done

**Test at:** S2 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

The name is a pun on "bedside manner": the app is the patient, and the tool examines it calmly and explains what it found in plain words.

The page keeps its current look here. Ticket 17 changes it.

## Page

- [x] The header, browser tab titles, page description and icon use the new name and mark; the icon is readable at 16 px
- [x] Nothing overflows at 375 px wide
- [x] A component test covers the new name in the header; existing behavior tests still pass

## Docs and names

- [x] `README.md`: new title, an intro that explains the name in one line, and the "Run Bugside Manner" and "Status" sections
- [x] `docs/plan.md`: title, goal, and tickets 16 to 18 added to the build order in section 9
- [x] `CLAUDE.md`, `docs/build-swarm.md`, `docs/agents/` and the spec's title use the new name where they mean the product
- [x] The root `package.json` name is `bugside-manner`, and the lockfile matches
- [x] A search for `support triage` and `bug-triage-swarm` finds only the paths kept below and history

## Not changing

These are paths or describe what the code does, and renaming them would break open worktrees and links for no gain:

- the `triage/` folder, the `@triage/*` packages, `triage.config.yaml` and the `dev:triage` and `test:triage` scripts
- `.scratch/support-triage/`
- the local `bug-triage-swarm` folder and `../bug-triage-swarm-worktrees/`
- the demo app, which is a separate product
- "triage" as the word for the activity

## Done when

- [x] Typecheck, lint and the full test suite pass

## Comments

This ticket first included a new theme with a bug character. The draft was shown on 2027-01-02 and rejected as too childish for a work tool, so the look moved to ticket 17.
