# 08: Investigate using logs and health

**What to build:** The agent can find a client's requests around a given time, follow one request through every service, and check whether the app is healthy.

**Blocked by:** 06 (Investigate using the app's code), and 03 (Limit every agent tool's results) in `.scratch/dev-environment/`

**Status:** done

**Test at:** S4 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [x] Search by service, time, level, user, request ID and text; health check noise is hidden
- [x] One request can be shown in time order across all services
- [x] "No matching logs" is clearly different from "logs could not be read"
- [x] Results are size-limited, and the agent is told when they were cut
- [x] Search values can't be used to run commands
- [x] Log source is chosen in config: Docker Compose or a file
- [x] Typecheck, lint and the full test suite pass

## Comments

- **Docker reports no error when the containers are gone**, so "no matching lines" and "no logs at all from then" are separate answers, next to the error for logs that can't be read.
- **Only health checks that passed are hidden.** A failed one is evidence of an outage.
- **Finding nothing lists what was searched, for each service.** Containers can be of different ages: in the demo app, MySQL's logs went back two weeks further than the services' logs, so one period for all of them would have been wrong.
- **The web container now checks `/login?healthcheck`**, which Next.js leaves out of its log. Its log is plain text, and the old check of `/` looked like a visitor.
- **Searching by request ID shows every line of it**, so there is no second tool for following a request.
- **Not tried with the real model yet.** The tools were run on the demo app's own container logs, and the agent's use of them was tested with the fake model only.
