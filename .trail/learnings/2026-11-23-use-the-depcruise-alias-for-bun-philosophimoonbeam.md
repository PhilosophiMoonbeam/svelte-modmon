---
title: Use the depcruise alias for Bun dependency gates
author: PhilosophiMoonbeam
date: 2026-11-23
branch: main
id: l-8b0e6832
scope: repo
status: active
src: agent
touches:
  - skills/svelte-modmon/references/verification.md
---

## Decided
In skills/svelte-modmon/examples/tenant-projects/package.json, use `bun run --bun depcruise --config dependency-cruiser.cjs src`. This verifies the graph rule in skills/svelte-modmon/references/verification.md without leaving Bun.

## Tried and ruled out
`bun run --bun dependency-cruiser` selected the same-basename `dependency-cruiser.cjs` source file before the local executable. It exited zero without inspecting dependencies. Explicit `enhancedResolveOptions.importsFields` is rejected by dependency-cruiser 18.9; the resolver uses the package `imports` map by default.

## Watch out
A zero exit is not enough when moving this gate. Observe a nonempty resolved graph and reject a deliberate private relative import from both `.ts` and `.svelte`; remove those probes after the check. Biome's legacy Svelte extraction does not see `use:enhance` or template reads; use its pinned full-support parser and keep `svelte-check` as an independent gate.
