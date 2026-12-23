# 05: Check the board in a real browser

**What to build:** One test opens, closes and deletes a task in a real browser, so broken navigation is caught.

**Blocked by:** 04 (Run the app from any worktree)

**Status:** ready-for-agent

**Test at:** E2 (agreed in the spec)

**Read first:** `.scratch/dev-environment/spec.md` and `CLAUDE.md`

- [ ] One Playwright test opens, closes and deletes a task through the web app
- [ ] It runs with the end-to-end tests, against an isolated stack
- [ ] It fails when opening or closing a task no longer changes the address
- [ ] The README says how to install the browser it needs
- [ ] Typecheck, lint and the full test suite pass
