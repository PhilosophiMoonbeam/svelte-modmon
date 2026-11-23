# Module boundaries and evolution

Default to one SvelteKit deployable. Split business ownership inside it before splitting deployment. A module is a vertical capability: it owns its decisions, state changes, and capability-specific UI. A URL, table, technical layer, or SvelteKit lifecycle hook is not a capability boundary.

## Find the owner

1. Describe the change as a business operation. List the rules that must hold, the records changed, and which decisions must succeed or fail together.
2. Name the capability that can enforce each rule and authorize each write. Keep state transitions that enforce the same invariant with one owner. Give other capabilities a public operation or read contract, not direct access to the owner's tables or repository.
3. Check the boundary against real changes. Changes to the same policy should usually stay in one module; policies with different owners and independent change patterns can separate. A shared screen does not imply shared ownership. If two proposed modules repeatedly need each other's internals to preserve a rule, redraw the boundary or name the workflow that coordinates them.

For example, add draft invoice editing to Billing: it already owns invoice totals, status transitions, and writes. Put the “only drafts can be edited” rule in Billing's server operation and expose `updateDraftInvoice` through its server facade. Let the page assemble the editor from Billing's browser facade if the route renders it directly; keep its fields and invoice-specific helpers private. A new renewal screen alone does not justify a second capability. Subscriptions earns its own boundary when it owns independently changing eligibility and renewal state, such as grace periods and cancellation rules. A renewal workflow can then call both facades without taking over either policy.

## Place the code

```text
src/
├── routes/invoices/        # page shell and request/response adapters
├── modules/billing/
│   ├── index.ts            # browser-safe DTOs, error codes, selected UI
│   ├── index.server.ts     # public server use cases
│   ├── ui/                 # owned UI implementation
│   └── server/             # pure rules, use cases, persistence adapters
├── server/                 # server-only wiring and cross-module workflows
└── lib/                    # domain-independent utilities and UI (#lib)
    └── server/             # domain-independent server infrastructure
```

- Keep pure rules independent of SvelteKit, persistence, and external SDKs. Server use cases enforce policy and sequence effects; private adapters translate database and provider behavior. Put shared infrastructure such as the pool in `src/lib/server`; server hooks or bootstrap wiring can own its initialization. Invoice queries and writes still belong to Billing.
- The browser facade (`index.ts`) exposes transport-safe DTOs, displayable error codes, and only the UI that callers need to render directly. Private UI and its local props, state, and helpers stay inside the capability; a public component may still import private components. The server facade (`index.server.ts`) exposes named operations and the server-side contracts callers need to invoke them, not raw rows, repositories, or adapter errors. Neither facade re-exports private internals or uses wildcard barrels.
- The route shell owns navigation, layout, page assembly, and SvelteKit request/response translation. The module owns UI that expresses its capability, such as rendering an invoice's allowed actions. The server decides whether an action is allowed; UI does not enforce the invariant.
- Use server `load`, form actions, and `+server` handlers by default. If opting into experimental remote functions, declare each named `*.remote.ts` surface separately, outside a `server` directory. It is a delivery adapter that calls server use cases, not a barrel export or a second owner of the rules.

Treat Kit's server-only marking separately from capability visibility. In Kit 3, a `server` filename segment (for example `invoice-repository.server.ts`) marks a project module server-only. A directory named exactly `server` also marks its contents, except under `src/routes` or `static`. Thus `src/server` and `src/modules/billing/server` count, but a logical `persistence` folder, a `#` alias, or `src/routes/invoices/server` does not. Mark server-only files explicitly when they sit outside a recognized `server` directory.

## Enforce import direction

Read arrows from importer to dependency. Use SvelteKit 3 `#lib` for shared code and explicit `package.json` `imports` entries for capability facades and any adopted remote surfaces. Do not map wildcards or aliases into module internals.

| Importer | May depend on |
| --- | --- |
| Browser-capable route and UI code | Browser-safe shared code and declared browser facades; explicitly adopted remote surfaces for delivery calls |
| Server delivery adapters | Browser-safe shared code, declared browser and server facades, and declared composition entry points for wired operations and workflows; not pools or composition internals |
| Capability implementation | Its own internals on the same side of the client/server boundary (server may also use its browser-safe code), shared code for that side, and another capability's declared facade only for an intentional, acyclic dependency |
| `src/server` composition | Declared capability facades and shared server or browser-safe infrastructure |
| `src/lib` | Other domain-independent shared code; only server code may depend on `src/lib/server` |

No capability or shared code imports routes or `src/server`; shared code never imports capabilities. Server-only marking prevents browser leakage, not access by another server module. An invoice action in `+page.server.ts` may call Billing's server facade directly, or a declared composition entry point if the operation needs wiring. A renewal action calls the declared renewal workflow entry point, which calls the Subscriptions server facade for eligibility and the Billing server facade to issue the invoice. Neither adapter imports the pool or private wiring. The workflow must not reach into `src/modules/billing/server/invoice-repository.ts`, even from server-only code or through an alias: that bypasses Billing's public operation.

**Check:** In CI, resolve imports to files and check the matrix, declared facade targets, and cycles in the capability graph. Include relative paths, aliases, re-exports, type imports, and dynamic imports; reject cross-boundary imports whose targets cannot be checked. Test that the rules catch a deep repository import even when its alias looks public, and that the browser facade has no transitive server dependency. Run SvelteKit's compiler checks and production build separately; a module graph test does not replace Kit's browser/server checks, and unit tests alone do not establish that boundary.

## Extract incrementally

Map current callers, invariants, readers, and writers before moving an operation. Make the owner's operation the single write path for the invariant, then switch callers one at a time. For invoice editing, move the draft check and write together into Billing; the old endpoint can still translate its old request format, but it must delegate to the same Billing operation as the new action. Leaving the old endpoint writing through its own repository or adding a second write for comparison is not a safe gradual migration.

Exercise both entry points against the same operation contract during coexistence: for example, edits to a finalized invoice must fail and leave persisted state unchanged. Remove the old endpoint, alias, and superseded rules or adapters when resolved imports and caller inventory (including jobs and external clients, where applicable) show no remaining callers, and a boundary test exercises the replacement. Do not infer that an endpoint is unused just because its in-repo imports are gone.

Extract a service only when measured release coordination, resource pressure, or failure spread shows a need for independent deployment, scaling, or isolation that in-process changes cannot meet. Require a stable contract and exclusive write ownership, and account for network, consistency, and operations costs before moving the process boundary.

Primary docs: [SvelteKit project structure](https://svelte.dev/docs/kit/project-structure), [server-only modules](https://svelte.dev/docs/kit/server-only-modules), [SvelteKit 3 import migration](https://svelte.dev/docs/kit/migrating-to-sveltekit-3#lib-is-now-lib), and [remote functions](https://svelte.dev/docs/kit/remote-functions).
