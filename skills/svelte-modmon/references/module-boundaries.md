# Module boundaries and evolution

Default to one SvelteKit deployable. Split business ownership inside it before splitting deployment. A module is a vertical capability: it owns its decisions, state changes, and capability-specific UI. A URL, table, technical layer, or SvelteKit lifecycle hook is not a capability boundary.

## Find the owner

1. Describe the change as a business operation. List the rules that must hold, the records changed, and which decisions must succeed or fail together.
2. Name the capability that can enforce each rule and authorize each write. Keep state transitions that enforce the same invariant with one owner. Give other capabilities a public operation or read contract, not direct access to the owner's tables or repository.
3. Check the boundary against real changes. Changes to the same policy should usually stay in one module; policies with different owners and independent change patterns can separate. A shared screen does not imply shared ownership. If two proposed modules repeatedly need each other's internals to preserve a rule, redraw the boundary or name the workflow that coordinates them.

For example, Billing owns invoice totals, invoice status transitions, and invoice writes. Subscriptions owns renewal eligibility. A renewal page can show both without owning either decision. A change to invoice rounding belongs in Billing even if its first visible effect is on that page.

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

- Keep pure rules independent of SvelteKit, persistence, and external SDKs. Server use cases enforce policy and sequence effects; private adapters translate database and provider behavior. A shared database client can live in `src/lib/server`; invoice queries and writes stay with Billing.
- Expose only named contracts. `index.ts` exposes transport-safe DTOs, expected error codes suitable for display, and intentionally public UI. `index.server.ts` exposes server operations, not raw rows, repositories, or adapter errors. Keep all other files private; do not re-export private modules or wildcard barrels through a facade.
- The route shell owns navigation, layout, page assembly, and SvelteKit request/response translation. The module owns UI that expresses its capability, such as rendering an invoice's allowed actions. The server decides whether an action is allowed; UI does not enforce the invariant.
- Use server `load`, form actions, and `+server` handlers by default. If opting into experimental remote functions, declare each named `*.remote.ts` surface separately, outside a `server` directory. It is a delivery adapter that calls server use cases, not a barrel export or a second owner of the rules.

## Enforce import direction

Read arrows from importer to dependency. Use SvelteKit 3 `#lib` for shared code and explicit `package.json` `imports` entries for capability facades and any adopted remote surfaces. Do not map wildcards or aliases into module internals.

| Importer | May depend on |
| --- | --- |
| Browser-capable route and UI code | Browser-safe shared code and declared browser facades; explicitly adopted remote surfaces for delivery calls |
| Server route adapters | Browser-safe shared code, declared browser and server facades, and `src/server` composition |
| Capability implementation | Its own internals on the same side of the client/server boundary (server may also use its browser-safe code), shared code for that side, and another capability's declared facade only for an intentional, acyclic dependency |
| `src/server` composition | Declared capability facades and shared server or browser-safe infrastructure |
| `src/lib` | Other domain-independent shared code; only server code may depend on `src/lib/server` |

No capability or shared code imports routes or `src/server`; shared code never imports capabilities. Server-only marking prevents browser leakage, not access by another server module. A `+page.server.ts` action may translate an invoice request into a call to Billing's server facade. A renewal workflow in `src/server` may call the Subscriptions server facade for eligibility and the Billing server facade to issue an invoice. The workflow must not reach into `src/modules/billing/server/invoice-repository.ts`, even from server-only code or through an alias: that dependency bypasses Billing's rules.

**Check:** In CI, resolve imports to files and check the matrix, declared facade targets, and cycles in the capability graph. Include relative paths, aliases, re-exports, type imports, and dynamic imports; reject cross-boundary imports whose targets cannot be checked. Test that the rules catch a deep repository import even when its alias looks public, and that the browser facade has no transitive server dependency. Run SvelteKit's compiler checks and production build separately; a module graph test does not replace Kit's browser/server checks, and unit tests alone do not establish that boundary.

## Extract incrementally

Use a strangler inside the monolith. Map current callers, invariants, data readers and writers, and the intended owner and public edge for each caller. Preserve existing behavior with tests at the operation boundary. Move one operation and its rule enforcement behind the new owner, switch one caller or route at a time, and track what still uses the old path. During coexistence, old and new callers must use one authoritative write path for each invariant; do not add uncoordinated dual writes. Confirm the switched path preserves outcomes and ownership, then remove replaced callers, aliases, rules, and adapters as they become unused.

Review a migration by asking which caller moved, which facade it now uses, who writes the data before and after, what protects the invariant during rollout, and how to tell the legacy path is gone. Extract a service only when measured release coordination, resource pressure, or failure spread shows a need for independent deployment, scaling, or isolation that in-process changes cannot meet. Require a stable contract and exclusive write ownership, and account for the network, consistency, and operations costs before moving the process boundary.

Primary docs: [SvelteKit project structure](https://svelte.dev/docs/kit/project-structure), [server-only modules](https://svelte.dev/docs/kit/server-only-modules), [SvelteKit 3 import migration](https://svelte.dev/docs/kit/migrating-to-sveltekit-3#lib-is-now-lib), and [remote functions](https://svelte.dev/docs/kit/remote-functions).
