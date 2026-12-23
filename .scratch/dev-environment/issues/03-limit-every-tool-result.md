# 03: Limit every agent tool's results

**What to build:** No agent tool can return more than the Agent SDK passes on, including tools that don't exist yet.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Test at:** S4 (agreed in the spec)

**Read first:** `.scratch/dev-environment/spec.md` and `CLAUDE.md`

- [ ] The limit is applied where every tool is defined, so a new tool gets it without extra code
- [ ] A result over 30,000 characters is cut at a line break and ends with a note that says so
- [ ] The code tools still cut in their own way first and say where to continue
- [ ] A test with a made-up tool proves the limit
- [ ] Typecheck, lint and the full test suite pass
