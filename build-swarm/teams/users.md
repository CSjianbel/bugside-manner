# Team brief: users

- **Folder:** `apps/task-manager/services/users/` (the only place you can edit)
- **Workspace:** `@task-manager/users`
- **Owns:** schema `users_db`: `User`, `Team`, `TeamMember` (see `docs/plan.md` §3)
- **Endpoints:** everything under "Users service" in `docs/contracts.md`

## What to build

1. **Prisma schema and first migration** for `User`, `Team` and `TeamMember`. Create the migration with `npx prisma migrate dev --name init` in your folder (it targets the test DB). Commit the migration files.
2. **Register and login.**
   - Hash passwords with `bcryptjs` (cost 10).
   - Login returns a JWT signed with `jose`: HS256, secret from `JWT_SECRET`, `sub` = userId, 7-day expiry.
   - A wrong email and a wrong password give the _same_ error.
   - Emails are stored lowercased and unique.
3. **Users:** single and batch lookup. `passwordHash` must never appear in any response.
4. **Teams and members:**
   - The creator becomes OWNER, in the same transaction as creating the team.
   - Only an OWNER can add members (by email).
   - Adding an existing member gives `CONFLICT`.
   - Team lists only include teams the caller belongs to.
   - The membership check endpoint returns 200 or 404 and is fast. Tasks calls it on every assignment.
5. Wire the routes into `createApp`, validate inputs with the shared zod schemas, and log the key events: user registered, team created, member added, failed logins (without the email's password, obviously).

## Notes

- Identity comes from the `x-user-id` header, which the gateway sets. Internal endpoints that need a caller must return 401 without it.
- Packages already installed: `bcryptjs`, `jose`, `zod`. Don't install anything else; file a request instead.
- Service integration tests run against the test DB on 127.0.0.1:3307, which is already configured.
