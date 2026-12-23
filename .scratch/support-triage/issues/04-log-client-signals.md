# 04: Log client signals

**What to build:** From the logs, an engineer can tell which browser and app version made a request, and why a login failed.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Test at:** S1, S2 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] The web app sends its version with every request; the gateway logs it with the browser's user agent
- [ ] Both values are length-limited, and a missing or odd value never fails a request
- [ ] Failed logins log a reason, and the user ID when the account exists
- [ ] The login response is unchanged, so it still doesn't reveal which emails exist
- [ ] No emails, passwords or cookies appear in logs
- [ ] Typecheck, lint and the full test suite pass
