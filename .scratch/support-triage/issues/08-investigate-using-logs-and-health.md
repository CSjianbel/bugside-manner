# 08: Investigate using logs and health

**What to build:** The agent can find a client's requests around a given time, follow one request through every service, and check whether the app is healthy.

**Blocked by:** 06 (Investigate using the app's code), and 03 (Limit every agent tool's results) in `.scratch/dev-environment/`

**Status:** ready-for-agent

**Test at:** S4 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] Search by service, time, level, user, request ID and text; health check noise is hidden
- [ ] One request can be shown in time order across all services
- [ ] "No matching logs" is clearly different from "logs could not be read"
- [ ] Results are size-limited, and the agent is told when they were cut
- [ ] Search values can't be used to run commands
- [ ] Log source is chosen in config: Docker Compose or a file
- [ ] Typecheck, lint and the full test suite pass
