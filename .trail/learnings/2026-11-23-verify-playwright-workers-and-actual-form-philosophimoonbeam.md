---
title: Verify Playwright workers and actual form enhancement under Bun
author: PhilosophiMoonbeam
date: 2026-11-23
branch: main
id: l-b0182131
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
Use the locked CLI in `skills/svelte-modmon/examples/tenant-projects/package.json` under Bun because both Chromium projects passed with Bun 1.4.5 and Playwright 1.65.1. Keep seed tokens and the admin URL out of the serving process.

## Tried and ruled out
Test discovery alone does not start the WebServer or workers. DOM visibility is not proof of enhancement because `src/routes/+page.svelte` renders the SSR form before Kit registers its enhanced submit listener.

## Watch out
`tests/projects.spec.ts` waits for the registered enhancement marker, then asserts navigation versus fetch on the actual POST and reloads to check persisted state. Re-run that proof when upgrading the runner or Bun; the verified channel was Chrome.
