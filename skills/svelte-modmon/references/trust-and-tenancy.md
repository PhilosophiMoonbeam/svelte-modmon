# Trust and tenancy

**Default:** Authenticate the request once, then authorize each protected operation against current state. Carry the verified tenant through every read, write and side effect. Deny by default; a valid session is not permission.

## From request to operation

1. **Edge → Kit.** Terminate TLS at a trusted edge. Reject unknown hosts; strip client-supplied forwarding headers and let only the trusted proxy set the ones the adapter uses. Prevent direct access that bypasses the proxy. For a deployment with one public origin, set Kit 3 `paths.origin` to that origin when request headers cannot reliably establish it. With multiple origins, validate the public host and scheme against configured origins at the edge and verify that the deployed adapter reconstructs them correctly. A valid host is still only a tenant selector.
2. **`src/hooks.server.ts` → `event.locals`.** Before `resolve(event)`, `handle` reads the opaque session cookie and verifies it against the authoritative server-side session store. Require a live, unexpired, unrevoked session and an active principal. Declare the minimal nullable principal in `App.Locals` in `src/app.d.ts`; populate it from the verified record, never from user input. Missing or invalid credentials establish no principal. If verification is unavailable, fail closed for protected operations; do not use stale identity.
3. **Ingress → capability.** Validate input and resolve tenant and resource selectors against server-owned state. URL, host, form, header and tenant-cookie hints select candidates; none grants authority. Require current membership (or an explicit service grant), locate the resource within the authorized tenant, then check the operation-specific role or grant and any ownership, ACL or resource-state rules. Pass the verified actor and scope explicitly to the capability's server facade; centralize policy there so alternate callers cannot skip it. For mutations, enforce that scope in the write itself; if revocation must win a race with the write, order the authorization decision and mutation transactionally with the revocation.

| Ingress | Where the decision happens |
| --- | --- |
| Server `load` in `+page.server.ts` or `+layout.server.ts` | Use `locals` and authorize each protected read before fetching or returning data. Layouts may not rerun, and page and layout loads can run in parallel. Route groups organize delivery; neither groups nor parent layouts guard descendants. |
| Form action or `+server.ts` handler | Use the handler's own `locals`; authorize the specific method, action and target even when the UI hid the control or a previous load allowed access. |
| Adopted `*.remote.ts` export | Treat every invocation as server ingress; validate arguments and authorize each target, including every item in a batch. Caller-page route, params and URL are not authority. Use `getRequestEvent` only to obtain request context in delivery adapters, not in capability services or workers. |
| Integration API or webhook | Verify the credential or signature and enforce the provider's replay policy. Resolve the allowed tenant from the authenticated integration's server-side registration, not the payload. Authorize before applying or enqueueing the event. |
| Download or stream request (including `query.live` if adopted) | Authorize the object or subscription in its verified tenant before returning bytes, issuing a URL or opening a stream. A known object key, topic or resume cursor is not a grant. |
| Worker or scheduled consumer | Authenticate the broker/producer path and use a scoped service identity. Re-establish tenant and target from a trusted job record, check current operation authority, and reauthorize the initiating actor for delegated work. A system job needs its own explicit grant; an old enqueue decision is not a grant. |

Use a host-only session cookie (omit `Domain`), `Secure`, `HttpOnly` and `SameSite=Lax` by default (`Strict` where flows permit). Use an explicit `Path`; prefer `__Host-` with `Path=/` for a host-wide cookie. Keep Kit's form and remote origin protection; leave `csrf.trustedOrigins` empty unless an exact, documented external origin must submit forms. For cookie-authenticated mutations outside Kit's protection, enforce CSRF protection explicitly, such as a session-bound token. `SameSite` is defense in depth, not a substitute. Do not mutate on `GET`.

Sources: [Kit authentication](https://svelte.dev/docs/kit/auth), [load authentication](https://svelte.dev/docs/kit/load#Implications-for-authentication), [remote functions](https://svelte.dev/docs/kit/remote-functions), [Kit 3 configuration](https://svelte.dev/docs/kit/migrating-to-sveltekit-3#Configuration), [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [OWASP CSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).

## Identity and scope transitions

- **Login, elevation and logout:** At login or a session privilege change, issue a new identifier and invalidate the old server record as part of the same transition. On logout, revoke server-side and clear the cookie with matching scope. On compromise or account disablement, revoke all affected sessions. If a Kit form action changes authentication and renders without a redirect, update `event.locals` too: `handle` does not rerun before the following loads.
- **Membership change:** Recheck membership and roles from authoritative state at each operation, not from session snapshots. On removal or downgrade, invalidate affected permission-sensitive state, terminate subscriptions that are no longer authorized and reauthorize delegated work on execution. Unavailable policy state cannot authorize delivery or execution.
- **Tenant switch:** Prefer a tenant-specific URL so tabs can select independently. Verify the destination before loading it; changing selection neither grants destination access nor revokes still-valid access to the previous tenant. If the product enforces one active tenant per session, change it with a CSRF-protected mutation after verifying membership. Store the selection and revision server-side; require the expected revision on active-scope operations and reject mismatches. Never retarget an old action to the new tenant. Bind deferred or replayable writes to the original actor, tenant and target with a server-verified intent; reject mismatches and reauthorize retries.
- **Client cutover:** On a known identity or scope change, hide the old view, stop queued submissions and close old subscriptions. Clear scope-bound stores, drafts and caches; cancel in-flight reads where possible and ignore late results from the previous scope. Do not persist protected data in history state, Kit snapshots or service-worker caches; revalidate before revealing a restored view. Kit deduplicates remote queries by arguments: include the tenant and a non-secret client generation that changes on cutover, or discard old instances on a full document load. Neither is authority. `refreshAll()` refreshes active remotes and current loads but preserves `page.state`; it does not replace this teardown. Notify other tabs of shared session changes so they revalidate too.

Sources: [Kit action rerendering](https://svelte.dev/docs/kit/form-actions#Loading-data), [Kit remote query deduplication](https://svelte.dev/docs/kit/remote-functions#query-Deduplication), [Kit navigation](https://svelte.dev/docs/kit/$app-navigation#refreshAll), [Kit snapshots](https://svelte.dev/docs/kit/snapshots), [OWASP session renewal](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#renew-the-session-id-after-any-privilege-level-change).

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

Database row-level security (RLS) is defense in depth, not application authorization. It does not protect object storage, caches, queued work or stream delivery. Apply verified scope independently at those boundaries. See [Persistence](persistence.md) for database predicates, roles, transaction context and reuse checks.

- **Caches and objects:** Authorize before lookup or delivery. Namespace keys by verified tenant and by subject or permission scope where results vary; invalidate or version permission-sensitive entries on policy changes. Default protected responses to `Cache-Control: private, no-store`. Scope object keys and access policies by tenant, with private storage. If immediate revocation is required, proxy downloads through authorization instead of issuing bearer URLs that remain valid until expiry.
- **Jobs and streams:** Bind jobs to an authenticated producer and to the verified tenant, target and operation. Recheck before each execution or retry; deny revoked or stale work, and scope deduplication to tenant and operation without bypassing authorization. Bind subscriptions and resume cursors to verified scope. Reauthorize on reconnect and during fan-out; stop delivery on revocation or when verification fails. Do not treat a successful handshake as ongoing permission.

## Privileged support exception

For example, expose an invoice delivery-status diagnostic as a distinct, read-only capability using a separate support identity and least-privileged credentials. Require a current, revocable grant for that operator, operation, tenant and invoice, with a case reference and expiry. Tenant administration, a case reference alone and a client-supplied support flag do not grant access. Do not impersonate the tenant or fall back to support authority from a denied tenant path.

Record the decision in a restricted, durable audit trail with opaque operator, grant, case and target identifiers, operation, time and outcome. Require the audit record before releasing the allowed result; deny if the grant cannot be verified or the audit write cannot complete. Record denied attempts when the trail is available, without credentials, raw input or invoice content.

## Negative proofs

- **Direct ingress:** With a valid tenant A session, call the protected action or endpoint directly with tenant B's target and a forged tenant hint. Repeat through any adopted remote or integration exposing the operation with an identity limited to A. Assert denial without target details and unchanged persisted state and side effects. Request B's object or stream directly; assert no bytes, URL or subscription are returned.
- **Scope change:** Warm A's cache, then switch to B with the same tenant-local resource key. Assert B gets only B's value even after a delayed A response; the old subscription closes and no queued A submission runs in B. Keep a separate authorized A stream open, then remove A membership. Assert browser Back to A does not reveal cached A data, a fresh A read and a queued A retry are denied, and the open stream closes without new events. Assert no side effects. Replay a pre-rotation or logged-out session cookie and assert authentication fails.
- **Support:** Invoke the diagnostic directly as a tenant administrator and with a support grant for the wrong invoice or tenant; assert no data and a denial audit when available. With a valid grant, assert only the allowed status and a matching durable audit record. Make grant verification or audit persistence unavailable in turn: assert no status is released.

Source: [OWASP Multi-Tenant Security](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html).
