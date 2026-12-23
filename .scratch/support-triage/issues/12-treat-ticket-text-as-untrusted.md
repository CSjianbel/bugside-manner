# 12: Treat ticket text as untrusted

**What to build:** Instructions hidden in tickets, logs or records don't change what the agent does, and draft replies don't leak other clients' data.

**Blocked by:** 09 (A complete, checked report)

**Status:** ready-for-agent

**Test at:** S3, S4 (agreed in the spec)

**Read first:** `.scratch/support-triage/spec.md` and `CLAUDE.md`

- [ ] Ticket, log and database text is clearly marked as data
- [ ] Suspicious instructions are flagged to the engineer
- [ ] A reply containing an email address or ID that wasn't in the ticket is flagged before it can be copied
- [ ] The sender's identity is treated as claimed, not proven, and the report says so when it matters
- [ ] Ticket and report content is shown as plain text and can't run in the page
- [ ] A short security note covers what is sent to the model, 30-day retention on Opus 5.6, and what a real client app would need first
- [ ] Typecheck, lint and the full test suite pass
