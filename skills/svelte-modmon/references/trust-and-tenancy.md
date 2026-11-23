# Trust and tenancy

**Default:** Authenticate the request once, then authorize each protected operation against current state. Carry the verified tenant through every read, write and side effect. Deny by default; a valid session is not permission.

## From request to operation

1. **Edge → Kit.** Terminate TLS at a trusted edge. Reject unknown hosts; strip client-supplied forwarding headers and let only the trusted proxy set the ones the adapter uses. Prevent direct access that bypasses the proxy. For a deployment with one public origin, set Kit 3 `paths.origin` to that origin when request headers cannot reliably establish it. With multiple origins, validate the public host and scheme against configured origins at the edge and verify that the deployed adapter reconstructs them correctly. A valid host is still only a tenant selector.
2. **`src/hooks.server.ts` → `event.locals`.** Before `resolve(event)`, `handle` reads the opaque session cookie and verifies it against the authoritative server-side session store. Require a live, unexpired, unrevoked session and an active principal. Declare the minimal nullable principal in `App.Locals` in `src/app.d.ts`; populate it from the verified record, never from user input. Missing or invalid credentials establish no principal. If verification is unavailable, fail closed for protected operations; do not use stale identity. Revoke server-side on logout, clear the cookie with matching scope and rotate the identifier at login and privilege changes.
3. **Ingress → capability.** Validate input and resolve tenant and resource selectors against server-owned state. URL, host, form, header and tenant-cookie hints select candidates; none grants authority. Require current membership (or an explicit service grant), locate the resource within the authorized tenant, then check the operation-specific role or grant and any ownership, ACL or resource-state rules. Pass the verified actor and scope explicitly to the capability's server facade; centralize policy there so alternate callers cannot skip it. For mutations, enforce that scope in the write itself; if revocation must win a race with the write, order the authorization decision and mutation transactionally with the revocation.

| Ingress | Where the decision happens |
| --- | --- |
| Server `load` in `+page.server.ts` or `+layout.server.ts` | Use `locals` and authorize each protected read before fetching or returning data. Layouts may not rerun, and page and layout loads can run in parallel. Route groups organize delivery; neither groups nor parent layouts guard descendants. |
| Form action or `+server.ts` handler | Use the handler's own `locals`; authorize the specific method, action and target even when the UI hid the control or a previous load allowed access. |
| Adopted `*.remote.ts` export | Treat every invocation as server ingress; validate arguments and authorize each target, including every item in a batch. Caller-page route, params and URL are not authority. Use `getRequestEvent` only to obtain request context in delivery adapters, not in capability services or workers. |
| Worker or scheduled consumer | Authenticate the broker/producer path and use a scoped service identity. Re-establish tenant and target from a trusted job record, check current operation authority, and reauthorize the initiating actor for delegated work. A system job needs its own explicit grant; an old enqueue decision is not a grant. |

Use a host-only session cookie (omit `Domain`), `Secure`, `HttpOnly` and `SameSite=Lax` by default (`Strict` where flows permit). Use an explicit `Path`; prefer `__Host-` with `Path=/` for a host-wide cookie. Keep Kit's form and remote origin protection; leave `csrf.trustedOrigins` empty unless an exact, documented external origin must submit forms. For cookie-authenticated mutations outside Kit's protection, enforce CSRF protection explicitly, such as a session-bound token. `SameSite` is defense in depth, not a substitute. Do not mutate on `GET`.

Sources: [Kit authentication](https://svelte.dev/docs/kit/auth), [load authentication](https://svelte.dev/docs/kit/load#Implications-for-authentication), [remote functions](https://svelte.dev/docs/kit/remote-functions), [Kit 3 configuration](https://svelte.dev/docs/kit/migrating-to-sveltekit-3#Configuration), [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [OWASP CSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).

## Client-visible failures

Map failures at the delivery boundary: `401` for missing or invalid authentication (an interactive page may redirect to sign-in); `403` for a denied operation; `404` when the resource is absent or its existence must stay hidden. Use safe field feedback with `fail(...)` for correctable form input and a generic `5xx` for unexpected failures. Returned action failures, redirects and explicit responses are not thrown errors handled by `handleError`.

Kit 3 sends expected and unexpected errors to [`handleError`](https://svelte.dev/docs/kit/hooks#handleError). Preserve only the safe public contract:

| `kind` | What may cross |
| --- | --- |
| `app` | Allowlisted status, message and public code from `error(...)`. Author these as public text. |
| `framework` | Framework status and safe message, such as `404 Not Found`. |
| `validation` | Server-side remote schema failure: generic `400 Bad Request`. Keep raw `issues` off the wire and out of logs. |
| `unknown` | Generic `500` and optionally an opaque correlation ID, never the thrown value. |

Project only authorized fields into load, action, endpoint, remote and stream responses. Never serialize `locals`, credentials, raw records or internal errors. Log structured, redacted categories and correlation IDs; omit PII, tokens, cookies, raw headers, user input and raw error payloads.

## Tenant scope beyond the request

- **Database:** Bind reads, joins and writes to the verified tenant with parameterized queries and tenant-aware constraints. With shared PostgreSQL tables, add RLS as defense in depth: cover row visibility and the tenant of inserted or updated rows, fail closed with missing context, and set context locally in the same transaction as the protected queries. Use a non-owner request role without superuser or `BYPASSRLS`; keep migration credentials separate. RLS neither authenticates the application caller nor makes arbitrary SQL safe: a policy based on writable session context trusts that context. Use stronger schema/database and credential isolation where contractual or threat-model requirements demand it.
- **Caches and objects:** Authorize before lookup or delivery. Namespace keys by verified tenant and by subject or permission scope where results vary; invalidate permission-sensitive entries on policy changes. Default protected responses to `Cache-Control: private, no-store`. Scope object keys and access policies by tenant, with private storage. If immediate revocation is required, proxy downloads through authorization instead of issuing bearer URLs that remain valid until expiry.
- **Jobs and streams:** Bind jobs to an authenticated producer and to the verified tenant, target and operation. Recheck before each execution or retry; deny revoked or stale work, and scope deduplication to tenant and operation without bypassing authorization. For streams, scope subscriptions, fan-out and resume cursors; revalidate on reconnect and stop future delivery when access is revoked. Do not treat a successful handshake as ongoing permission.
- **Administration:** Separate platform operations from tenant paths with explicit grants, operation and tenant-set limits, and audit. Use separate credentials for elevated work; tenant administrators are not platform administrators.

**Failure case and check:** A user can read an invoice, then loses tenant membership while a job and stream are active. A returned cache hit, completed stale job or continued stream delivery exposes data even with correct database RLS. Test valid access and cross-tenant denial through each ingress. After revocation, assert denial on the next request and retry, no unauthorized side effects or new stream events, and no error detail that reveals the other tenant. Exercise PostgreSQL with the deployed request role and reused connections across two tenants.

Sources: [OWASP Multi-Tenant Security](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html), [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), [transaction-local settings](https://www.postgresql.org/docs/current/sql-set.html).
