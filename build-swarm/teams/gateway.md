# Team brief: gateway

- **Folder:** `apps/task-manager/services/gateway/` (the only place you can edit)
- **Workspace:** `@task-manager/gateway`
- **Endpoints:** everything under "Gateway" in `docs/contracts.md`
- **Calls:** users, tasks and notify, through the `Upstreams` clients already in `createApp`

## What to build

1. **Session cookie.**
   - On a successful login, the gateway takes the JWT from the users service and sets it as the `session` cookie: `httpOnly`, `SameSite=Lax`, `Path=/`, max-age 7 days, and `Secure` only when `NODE_ENV=production`.
   - The token is **never** included in the JSON body sent to the browser.
   - Logout clears the cookie.
2. **Auth middleware.**
   - Verify the cookie's JWT with `jose` (HS256 pinned, expiry checked, secret from `JWT_SECRET`).
   - Put the user ID in the request context with `setContextUserId`, so the shared client forwards `x-user-id`.
   - Missing or invalid cookie: return 401 `UNAUTHENTICATED`.
   - The browser's own `x-user-id` is already ignored. Keep it that way, and keep the test for it.
3. **Routes.** Every `/api/*` route from the contract, written explicitly, one handler per route. No generic "forward any path" proxy, because that would expose internal endpoints like `/users?ids=`.
   - Validate input at the edge with the shared zod schemas before calling a service.
4. **Error pass-through.**
   - When a service answers 4xx, return the same status and `error.code` to the browser. The current `ServiceCallError` handling turns everything into 502, so add the 4xx case.
   - Real upstream failures (5xx, timeout) stay 502 `UPSTREAM_ERROR`.
5. Log one line per request (already done by the shared middleware). Log auth failures at `warn` without the token.

## Notes

- `cookie-parser`, `jose` and `zod` are installed. Don't install anything else; file a request instead.
- In tests, use fake upstream clients, as in the existing `tests/app.test.ts`. Sign test JWTs with the test secret.
