# 07: Investigate using the database

**What to build:** The agent can look up the client's records, and is unable to change anything.

**Blocked by:** 06 (Investigate using the app's code)

**Status:** ready-for-agent

**Test at:** S4 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] A repeatable script creates a `SELECT`-only login that can't read password hashes, and works on an existing database
- [ ] MySQL is reachable from the host only through the separate triage Compose file, on loopback
- [ ] The agent can read the schema and run one query at a time
- [ ] Tests prove that insert, update, delete, schema changes, file export and multiple statements all fail **using the login alone**, without our own checks
- [ ] Time, row and size limits apply, and the agent is told when results were cut
- [ ] Each query and its purpose appears in the case steps
- [ ] Typecheck, lint and the full test suite pass
