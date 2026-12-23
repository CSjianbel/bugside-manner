# 03: Limit every agent tool's results

**What to build:** No agent tool can return more than the Agent SDK passes on, including tools that don't exist yet.

**Blocked by:** None (can start immediately)

**Status:** done

**Test at:** S4 (agreed in the spec)

**Read first:** `.scratch/dev-environment/spec.md` and `CLAUDE.md`

- [x] The limit is applied where every tool is defined, so a new tool gets it without extra code
- [x] A result over 30,000 characters is cut at a line break and ends with a note that says so
- [x] The code tools still cut in their own way first and say where to continue
- [x] A test with a made-up tool proves the limit
- [x] Typecheck, lint and the full test suite pass
