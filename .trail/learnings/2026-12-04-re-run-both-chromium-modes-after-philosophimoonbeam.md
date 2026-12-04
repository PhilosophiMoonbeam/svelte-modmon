---
title: Re-run both Chromium modes after Playwright upgrades
author: PhilosophiMoonbeam
date: 2026-12-04
branch: main
id: l-003e8139
scope: repo
status: active
replaces: l-b0182131
src: agent
touches:
  - skills/svelte-modmon/examples/tenant-projects/package.json
  - skills/svelte-modmon/examples/tenant-projects/bun.lock
  - skills/svelte-modmon/examples/tenant-projects/playwright.config.ts
  - skills/svelte-modmon/examples/tenant-projects/README.md
  - skills/svelte-modmon/examples/tenant-projects/tests/projects.spec.ts
---

## Decided
Use the locked Playwright CLI under the pinned Bun runtime. For runner or Bun updates, run both native and enhanced Chromium projects against the built adapter. The documented bundled Chromium path works, not only system Chrome. Keep the admin URL and fixture tokens out of the serving process.

## Tried and ruled out
Test discovery does not start WebServer or workers. SSR form visibility is not proof of enhancement; the listener attaches after hydration. A staged curl POST with its default `Accept: */*` received a JSON action response with status 200, so that probe could not compare native form status.

## Watch out
Wait for the enhancement marker, then compare document navigation with fetch on the actual POST and reload to verify persisted state. When probing a native action with curl, send `Accept: text/html` and the same origin; the staged server returned the native redirect, and rejected the same form POST from a different origin.
