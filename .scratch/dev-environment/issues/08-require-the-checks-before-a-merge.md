# 08: Require the checks before a merge

**What to build:** GitHub refuses to merge a pull request while its checks fail.

**Blocked by:** 02 (Check every pull request)

**Status:** ready-for-human

**Test at:** Not tested

**Read first:** `.scratch/dev-environment/spec.md` and `CLAUDE.md`

- [ ] The repository owner adds a rule for `main` on GitHub that requires the four checks
- [ ] The rule also requires a pull request before merging
- [ ] A pull request with a failing check can't be merged
