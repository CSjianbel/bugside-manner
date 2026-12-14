# Team brief: notify

- **Folder:** `apps/task-manager/services/notify/` (the only place you can edit)
- **Workspace:** `@task-manager/notify`
- **Owns:** schema `notify_db`: `Notification` (see `docs/plan.md` §3)
- **Endpoints:** everything under "Notify service" in `docs/contracts.md`

## What to build

1. **Prisma schema and first migration** for `Notification`, with a unique `dedupeKey` and an index on `(userId, readAt)`. Create the migration with `npx prisma migrate dev --name init` in your folder (it targets the test DB). Commit the migration files.
2. **Create.**
   - Called by the tasks service.
   - A repeated `dedupeKey` returns the existing notification (200) instead of creating a second one (201). It must also be safe when two identical requests arrive at the same time: rely on the unique constraint, not a read-then-write check.
   - Store the `requestId` from the request context on the row.
3. **List.** Shows the caller's notifications only, newest first, with an `unread` filter and the unread count from the contract.
4. **Mark read.** Only the recipient can mark their own notification as read; anyone else gets 404. Marking an already-read notification again is a no-op that returns 200.
5. Log the key events: notification created, deduplicated, and read.

## Notes

- The caller's identity comes from `x-user-id`. Never accept a `userId` from the query string for listing.
- Packages already installed: `zod`. Don't install anything else; file a request instead.
