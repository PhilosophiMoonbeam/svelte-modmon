---
title: Generated Kit route types are unknown to depcruise
author: PhilosophiMoonbeam
date: 2026-11-23
branch: main
id: l-7f5502da
scope: repo
status: active
src: agent
touches:
  - skills/svelte-modmon/examples/tenant-projects/.gitignore
  - skills/svelte-modmon/examples/tenant-projects/bun.lock
  - skills/svelte-modmon/examples/tenant-projects/dependency-cruiser.cjs
  - skills/svelte-modmon/examples/tenant-projects/package.json
  - skills/svelte-modmon/examples/tenant-projects/src/routes/+page.server.ts
  - skills/svelte-modmon/examples/tenant-projects/src/routes/+page.svelte
  - skills/svelte-modmon/examples/tenant-projects/tsconfig.json
  - skills/svelte-modmon/references/bun-operations.md
  - skills/svelte-modmon/references/module-boundaries.md
  - skills/svelte-modmon/references/module-workflows.md
---

## Decided
Keep `svelte-kit sync` plus `svelte-check` and the adapter build separate from `deps:check`. In this graph, accept the exact unresolved `./$types` specifier only under `src/routes/`; the compiler owns that edge.

## Tried and ruled out
A dependency-cruiser 18.9.0 rule rejecting unresolved non-type `./$types` also rejected the legitimate `import type`. Unresolved edges were tagged `unknown` even after Kit generated declarations. JSON output reported violations but did not fail the invocation like the default error reporter.

## Watch out
Require a nonempty graph that includes actual `.svelte` imports, then confirm the default CLI's nonzero exit and rule/target for a known bad import. The Svelte preprocessor can erase type-only edges; graph evidence is not compiler or bundle evidence.
