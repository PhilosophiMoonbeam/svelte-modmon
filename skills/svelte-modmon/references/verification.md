# Verification and release gates

Use the narrowest gate that can fail for the risk. A production build, a green browser test, and a green RLS test prove different things. Keep test discovery disjoint: for example, plain TypeScript in `tests/unit/`, compiled Svelte tests in a Vitest project, PostgreSQL integration in `tests/postgres/`, and Playwright in `tests/e2e/`.

| Risk | Gate | Evidence required |
| --- | --- | --- |
| Wrong domain rule, validation, or DTO mapping | `bun test tests/unit/` | Exercise pure TypeScript via `bun:test`. Assert rejected cases and exact output, not only that a record was returned. |
| Rune updates or component behavior differ from intent | `bun run --bun vitest run` | Use the app's Vite config with its SvelteKit plugin. Configure a client project (e.g. Chromium Browser Mode) for DOM and effects; assert rendered state after the interaction. Bun's built-in test runner does not run the Svelte compiler for `.svelte` or rune-bearing `.svelte.ts`/`.svelte.js`. |
| Route types, template types, or compiler diagnostics regress | `bun run --bun svelte-kit sync && bun run --bun svelte-check --tsconfig ./tsconfig.json` | Generate Kit config and route `$types` first; check the full app, including `.svelte` files, even when Biome excludes them. |
| A private dependency or incorrect layer becomes reachable | Resolved import graph | Reject known bad edges through both aliases and relative paths; accept a declared facade import. |
| Browser code imports server-only code, or production bundling fails | `bun run --bun vite build` | Build with the release adapter and normal build environment, not `TEST=true`. Passing Vitest does not exercise Kit's server-only guard. |
| A route breaks without JavaScript, skips authorization, or serializes extra data | Playwright against the built deployment | Prove native and enhanced submissions where supported, denied access with unchanged state, and allowed response fields. |
| A missing tenant predicate, pooled context, or split transaction escapes unit tests | `bun test tests/postgres/` against disposable PostgreSQL | Prove policy behavior as the runtime role, context cleanup on the same backend, and committed/rolled-back effects. |

Tooling: [Bun test](https://bun.com/docs/test), [Svelte testing](https://svelte.dev/docs/svelte/testing), [Vitest Browser Mode](https://vitest.dev/guide/browser/), [Kit CLI](https://svelte.dev/docs/kit/cli), [svelte-check](https://github.com/sveltejs/language-tools/tree/master/packages/svelte-check), [Kit build](https://svelte.dev/docs/kit/building-your-app).

## Resolved import graph

Run the graph check in CI, for example as a project-owned `bun run check:boundaries` script. Extract imports, re-exports and literal dynamic imports from TypeScript, JavaScript and both script blocks in Svelte components. Include type-only edges when enforcing API ownership. Resolve each edge from its importer using the application's resolution rules: [`package.json` imports and `#lib`](https://svelte.dev/docs/kit/$lib), relative paths, extensions, and active client/server conditions. Compare canonical targets, not specifier prefixes. Fail on unresolved local edges; handle supported glob imports or reject them at boundaries rather than silently dropping them.

- Outside the owning module, admit only its explicit `index.ts`, `index.server.ts`, or named `*.remote.ts` entry points if adopted, and only from the allowed side. Reject private repositories, tables, internals, and foreign private re-exports. An alias resolving to a private file is still private.
- From `src/routes`, allow delivery code to call public module surfaces and declared server workflows, not repositories, database clients, schema, or private composition. Check route-local wrappers too; moving a forbidden edge from `+page.server.ts` into its helper does not legalize it.
- Keep `src/lib` independent of capability modules, routes, and server composition; its browser-safe code cannot depend on `src/lib/server`. Modules do not import routes or composition. Collapse files to their owning capability to detect module cycles, even when no individual file is in a cycle.

Test the checker with a legal facade edge, a private file reached by alias and by `../`, a route-to-database edge, an inverted shared dependency, and a two-capability cycle. It cannot prove access checks ran, SQL stayed tenant-scoped, response fields were safe, or unknown runtime specifiers stayed within the graph. The [Kit server-only guard](https://svelte.dev/docs/kit/server-only-modules) separately rejects client-reachable server-only imports, including indirect ones. It does not enforce domain privacy between server files or stop server data from being serialized into a response.

## Built-app browser gate

Build first. Configure Playwright's `webServer.command` to run the app's `bun run start` script, defined to launch the adapter output with the deployment runtime and test configuration. Use a loopback readiness URL, matching `use.baseURL`, and `reuseExistingServer: false` so a development server cannot satisfy the gate. `vite preview` can check the built app locally, but does not reproduce the deployment adapter. With `@playwright/test` installed and the Chromium project configured, run:

```sh
bun run playwright install --with-deps chromium
bun run playwright test
```

- **Native vs. enhanced:** Submit a stable form action with `javaScriptEnabled: false` in one project and enabled in another. Assert validation feedback, successful persistence and the expected final UI or redirect in both. Observe the matching action POST: `request.isNavigationRequest()` is true for native submission and false for `use:enhance`. A JS-enabled test that silently fell back to native is not evidence of enhancement.
- **Authorization and isolation:** Create separate browser contexts for authenticated tenant A and tenant B actors with independent test sessions. Use overlapping requests to the same release build and confirm each sees and can mutate only its own fixture data. Also test an anonymous request and a signed-in actor lacking the required role or membership. Use `context.request` to exercise protected endpoints/actions directly, not just disabled UI. Assert the specific denial or not-found contract, no foreign data, and no persisted change after denied mutations. A known-existing foreign fixture ID is a better negative control than a random nonexistent ID.
- **DTO exposure:** Assert exact allowed field names, nested shape and values in the actual endpoint, action and serialized load responses, including initial SSR document data where applicable. Use distinct fixture values for fields that must remain server-only. An absent DOM label alone does not establish that the data was not delivered.

See [Kit form actions](https://svelte.dev/docs/kit/form-actions), [Playwright web servers](https://playwright.dev/docs/test-webserver), [context options](https://playwright.dev/docs/api/class-browser#browser-new-context), [navigation requests](https://playwright.dev/docs/api/class-request#request-is-navigation-request) and [context requests](https://playwright.dev/docs/api/class-browsercontext#browser-context-request).

## Real PostgreSQL gate

Apply release migrations to disposable PostgreSQL matching the deployed version. Seed distinct, known A and B rows with a separate fixture role. Use the app's runtime role, driver, and transaction/context setup for the assertions; an owner or migration login is not a substitute. Probe identity and RLS in the transaction that executes the statements (example relation):

```sql
SELECT session_user, current_user, rolsuper, rolbypassrls,
       row_security_active('app.projects') AS rls_active
FROM pg_roles WHERE rolname = current_user;
```

Require the expected login and effective role, no superuser, `BYPASSRLS`, or table ownership, and active RLS on each covered table. Then run these checks:

| Risk | Falsifiable check |
| --- | --- |
| Missing or overly broad read policy | With no application tenant predicate, assert the complete visible ID set is exactly A's under A context and B's under B context. Query the other tenant's known ID directly in each direction; assert zero rows. |
| Existing foreign row can be changed | With the runtime role's applicable grants, update a permitted column on A's row as A (one affected row), then target B's known ID with the same statement shape (zero affected rows). Verify B's value is unchanged as B. This tests the old-row filter, not the new-row check. |
| New rows or updates can escape tenant scope | Under A context, succeed with a valid A insert and a valid update of a visible A row. Reject a valid insert for B and an update of the visible A row whose proposed values violate `WITH CHECK` (e.g. a move to B where that column is writable). Check the RLS diagnostic, not just SQLSTATE `42501`, which also covers missing grants. Check the required table/column privileges explicitly and isolate expected failures in separate transactions or savepoints. If a deployed grant prevents reaching a policy, record that as a grant check and exercise the policy separately on a disposable copy with only the needed grant; never broaden the deployed grant. |
| A reused connection retains a tenant | Limit the isolated pool to one backend where possible. In the app's tenant transaction, assert A's context is set and record `pg_backend_pid()`. Commit and release the connection; reacquire through the same pool and start a fresh transaction without setting tenant context. Require the **same** backend PID, `nullif(current_setting('app.tenant_id', true), '') IS NULL`, and no visible tenant rows. Repeat after rollback. No test-only reset between visits; a different PID is not evidence of reuse. |
| A workflow commits only some of its writes | Call the real workflow with a deterministic late failure after an earlier database write has executed. Verify from an independent transaction that all touched state remains at baseline, including any transactional outbox row. Run the success case and read back all expected changes together. Do not wrap the workflow in a test transaction that rolls back on its behalf. |

See [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), [policy semantics](https://www.postgresql.org/docs/current/sql-createpolicy.html), [role and privilege probes](https://www.postgresql.org/docs/current/functions-info.html#FUNCTIONS-INFO-ACCESS), [transaction-local settings](https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADMIN-SET) and [transactions](https://www.postgresql.org/docs/current/tutorial-transactions.html).

## CI

Require a committed `bun.lock` and a pinned Bun version. Run `bun install --frozen-lockfile`; fail on dependency drift rather than regenerating the lock in CI. Use local locked CLIs. Use `bun run --bun` for tools verified on the pinned Bun version; `bun run` alone honors the tool's shebang. Provision the [supported Playwright tool runtime](https://playwright.dev/docs/intro#system-requirements) when required; the app under test still runs on its deployment runtime.

Run `bun run --bun biome ci .` as a separate non-writing lint/format/assist gate (`bun run --bun biome check src` for local checks). [Biome's full Svelte 5 support](https://biomejs.dev/introduction/language-support/#html-super-languages-support) is experimental: opt in with `html.experimentalFullSupportEnabled` and enable `html.formatter.enabled` separately if adopting its formatter. Scope exceptions to affected files or rules. Keep `svelte-check` and the production build mandatory regardless of Biome settings. Run the graph, pure TS and Svelte gates before the slower database and browser lanes; block release when any required gate has failed or not run.

See [frozen Bun installs](https://bun.com/docs/pm/cli/install), [Bun script execution](https://bun.com/docs/runtime#--bun) and [Biome CI](https://biomejs.dev/reference/cli/#biome-ci).
