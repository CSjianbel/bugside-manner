# Team brief: tasks

- **Folder:** `apps/task-manager/services/tasks/` (the only place you can edit)
- **Workspace:** `@task-manager/tasks`
- **Owns:** schema `tasks_db`: `Task` (see `docs/plan.md` §3)
- **Endpoints:** everything under "Tasks service" in `docs/contracts.md`
- **Calls:** users (membership checks) and notify (create notification). Both are reached only through `createServiceClient`, with `USERS_URL` and `NOTIFY_URL` from the environment.

## What to build

1. **Prisma schema and first migration** for `Task`, with indexes on `(teamId, status)` and `(assigneeId)`. Create the migration with `npx prisma migrate dev --name init` in your folder (it targets the test DB). Commit the migration files.
2. **Create, list, get and update tasks.**
   - Every operation first checks that the caller is a member of the task's team, by calling the users membership endpoint.
   - A task from a team the caller isn't in returns 404, not 403, so its existence isn't revealed.
   - Lists filter by `teamId` (required), `status` and `assigneeId`.
3. **Assign.** This is the main flow of the app:
   1. load the task, scoped to its team
   2. check the caller is a member
   3. check the assignee is a member of the **same** team
   4. save `assigneeId`
   5. call notify to create a `TASK_ASSIGNED` notification with the dedupe key from the contract.
   - If the notify call fails, the assignment is still saved. Log the failure at `error` with the taskId and assigneeId, and still return 200 (see `docs/plan.md` §4).
   - Assigning to the current assignee again is allowed and must not create a duplicate notification.
4. Log the key events: task created, status changed (from → to), task assigned, and notify failed.

## Notes

- Never read `users_db` or `notify_db`. Your DB login can't, and the tests will show it.
- In tests, stub users and notify with fake `ServiceClient`s passed to `createApp`. Include the failure cases: users is down (expect 502), and notify is down (assignment still succeeds).
- Packages already installed: `zod`. Don't install anything else; file a request instead.
