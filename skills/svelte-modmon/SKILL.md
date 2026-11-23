---
name: svelte-modmon
description: >-
  Design and evolve a Bun-first Svelte 5 and SvelteKit 3 SaaS modular monolith.
  Use to architect the monolith, add a vertical feature, refactor module
  boundaries, or review the architecture. Also use to prove a SaaS server
  invariant such as authorization, tenant isolation, transaction atomicity,
  or exclusion of server code from browser bundles. Not for general Svelte questions.
---

# SvelteKit modular monolith

## Baseline

- Keep one deployable by default. Organize `src/modules/<capability>/` around business capabilities and their data owners, not framework layers. Prefer in-process calls to internal HTTP. Add a deployment boundary only for a demonstrated need.
- Expose browser-safe exports through `index.ts` and server operations through `index.server.ts`. Keep the rest private except for explicitly adopted, named `*.remote.ts` entry points. Use SvelteKit 3 `#lib` and explicit `package.json` `imports` mappings for module facades; do not map module internals with a wildcard.
- Put HTTP and page delivery in `src/routes`, server-only composition in `src/server`, and domain-independent shared code in `src/lib`. Put shared server-only infrastructure in `src/lib/server`. Domain modules do not import routes or the composition layer; `src/lib` does not depend on domain modules.
- Default to server `load` for page reads, form actions for page writes, and `+server` for HTTP interfaces. Enable remote functions or Async Svelte only by deliberate opt-in after checking the installed versions and configuration. Keep business rules in the owning module whichever delivery surface is used.
- Establish identity and tenant membership from trusted server context; authorize the operation and scope data access to that tenant. Treat browser data, including route parameters, as input rather than authority. Keep request state out of shared SSR singletons.
- Use Bun for dependency management, scripts, tests, and runtime where supported. Use Biome for supported lint and formatting. Run Svelte and TypeScript compiler checks independently of Biome and Bun transpilation. Verify the adapter output under the actual runtime rather than assuming compatibility from a successful build.

## Workflow

1. **Inspect.** Identify installed versions, configuration, deployment target, and existing checks. Trace the affected entry point through server context, facade, data access, and response. Note existing constraints before proposing a new convention. Use the table below to load only the references needed; consult version-matched primary docs for version-sensitive decisions.
2. **Design.** Name the owning capability, public surface, dependency direction, and delivery choice. For server work, identify the trusted inputs, authorization point, data owner, transaction boundary, and what must not cross into the browser. Name one realistic failure and the check that would detect it.
3. **Change.** Implement the smallest end-to-end slice: keep the delivery adapter thin, call the owning facade, and put invariants at the server operation and data boundary. For a refactor, migrate affected callers and remove obsolete paths. For design or review only, do not edit; evaluate the current or proposed flow against the same invariants.
4. **Verify.** For changes, run the applicable repository checks and the smallest tests that exercise the affected boundary. For a server proof, include a negative case through the real boundary, such as a denied cross-tenant write with unchanged persisted state. For a review, inspect existing evidence or name the missing proof. Distinguish passed, failed, and unrun checks.

## Choose references

Read only the rows that answer an open question or supply a needed check. Paths are relative to this skill.

| Need | Reference |
| --- | --- |
| Choose capability ownership, facade exports, import direction, or an extraction threshold | [Module boundaries](references/module-boundaries.md) |
| Choose and secure server load, form actions, endpoints, or remote functions | [SvelteKit delivery](references/sveltekit-delivery.md) |
| Design Svelte 5 composition, URL and component state, or request-safe SSR state | [UI state](references/ui-state.md) |
| Own tables and migrations, scope transactions, or use PostgreSQL row-level security | [Persistence](references/persistence.md) |
| Coordinate modules in-process, share an atomic transaction, or defer side effects | [Module workflows](references/module-workflows.md) |
| Resolve request identity, tenant membership, or per-operation authorization | [Trust and tenancy](references/trust-and-tenancy.md) |
| Prove import boundaries, compilation, rendered behavior, or isolation | [Verification](references/verification.md) |
| Choose Bun and Biome tooling, verify the adapter, or operate the deployed app | [Bun operations](references/bun-operations.md) |

## Runnable example

Open [tenant projects](examples/tenant-projects/README.md) when you need a concrete trace or proof for a tenant-scoped page load, form action, or atomic write. Its map points to the relevant code and checks; you do not need to run or read the example for unrelated tasks.

## Report

- **Design:** Give the affected module map, request and data flow, decisions, and acceptance checks. Explain any departure from the baseline.
- **Change:** Summarize the affected surface, enforced invariants, and verification results. Name remaining evidence gaps.
- **Review:** Lead with concrete findings in risk order. Give file or flow evidence, impact, and the smallest fix or proof. If there are no findings, state the reviewed scope and any unverified claims.
