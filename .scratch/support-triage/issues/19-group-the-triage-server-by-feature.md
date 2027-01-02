# 19: Group the triage server by feature

**What to build:** Someone new to the triage server can tell from its folders where things are. Today all 20 source files are in one folder. Nothing it does changes.

**Blocked by:** 09 (A complete, checked report)

**Status:** needs-triage

**Test at:** S3, S4 (agreed in the spec). The existing tests are the check; no new ones are needed

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

Do it before 10 to 13, so they add their code in the right place. Don't run it at the same time as any ticket that changes `triage/server`.

Express has no official layout. The two common ones group files by layer (`controllers/`, `services/`, `repositories/`) or by feature. This uses features: most of this server is an agent and its tools, which have no controller or repository, so layers would leave nearly everything in `services/`.

```
triage/server/
  src/
    index.ts            starts the server
    app.ts              builds the Express app
    contracts.ts        the API, shared with triage/web
    http/               errors, own-page-only
    cases/              routes, runner, store, report check, the investigator interface
    agent/              the investigator that uses the Agent SDK, its instructions
      tools/            agent-tool, code, database, log and health tools
    target/             the app that is investigated: config, source files, database, logs
  tests/                the same folders as src/
```

Imports go one way: `agent` may use `cases` and `target`, `cases` may use `target`, and `target` uses neither.

- [ ] The layout is in `docs/plan.md` section 2, with the reason in section 10. **Stop for approval before moving files**
- [ ] Files are moved with `git mv` in a commit of their own, so their history can be followed
- [ ] The case routes move out of `app.ts`
- [ ] `database` and `logs` no longer import their size limit from the agent's tools
- [ ] ESLint refuses an import in the wrong direction
- [ ] `@triage/server/contracts` still works for `triage/web` without a change there
- [ ] Saved cases are still read from and written to `triage/runs/`
- [ ] In the tests, only imports and file paths change, not what they check
- [ ] Typecheck, lint and the full test suite pass
