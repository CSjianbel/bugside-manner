# 02: Check every pull request

**What to build:** GitHub checks every pull request on a clean machine, so a merge doesn't rest on an agent's word.

**Blocked by:** 01 (Give every test run its own database)

**Status:** done

**Test at:** A passing and a failing run on its own pull request (agreed in the spec)

**Read first:** `.scratch/dev-environment/spec.md` and `CLAUDE.md`

- [x] Typecheck, lint, formatting and `npm test` run as separate jobs on pull requests and on pushes to `main`
- [x] It installs from the lockfile and uses the same database wrapper as a local run
- [x] It has read-only permissions, no secrets and no Claude key
- [x] Lint accepts unused variables that start with `_`
- [x] The pull request links a passing run, and a failing run from a deliberate break that was then reverted
- [x] Typecheck, lint and the full test suite pass
