# 07: Investigate using the database

**What to build:** The agent can look up the client's records, and is unable to change anything.

**Blocked by:** 06 (Investigate using the app's code), and 03 (Limit every agent tool's results) in `.scratch/dev-environment/`

**Status:** done

**Test at:** S4 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [x] A repeatable script creates a `SELECT`-only login that can't read password hashes, and works on an existing database
- [x] MySQL is reachable from the host only through the separate triage Compose file, on loopback
- [x] The agent can read the schema and run one query at a time
- [x] Tests prove that insert, update, delete, schema changes, file export and multiple statements all fail **using the login alone**, without our own checks
- [x] Time, row and size limits apply, and the agent is told when results were cut
- [x] Each query and its purpose appears in the case steps
- [x] The turn limit still leaves room: one trial ticket used 33 of 40 turns with the code tools alone
- [x] Typecheck, lint and the full test suite pass

## Comments

- **Turn limit:** raised from 40 to 60, because the agent now has more to look at. The instructions also ask it to do independent lookups in one turn. One trial with a made-up ticket about two problems, using code and database, took 29 turns, $0.44 and 44 seconds.
- **A `SELECT`-only login can change its own password.** MySQL allows that to every login. The tool's sessions are read-only, which blocks it.
- **A migration that adds a table or a column needs `npm run triage:db` again.** Until then the agent may not be able to read it.
