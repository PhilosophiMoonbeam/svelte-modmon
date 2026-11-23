---
title: Exclude Playwright output from the next Biome run
author: PhilosophiMoonbeam
date: 2026-11-23
branch: main
id: l-ba2c9a3e
scope: repo
status: active
src: agent
touches:
  - README.md
  - skills/svelte-modmon/SKILL.md
  - skills/svelte-modmon/examples/tenant-projects/README.md
  - skills/svelte-modmon/examples/tenant-projects/biome.json
---

## Decided
Exclude `test-results/` and `playwright-report/` in `skills/svelte-modmon/examples/tenant-projects/biome.json` because the local Biome configuration traverses them even when Git ignores them.

## Tried and ruled out
The first runbook lint passed before browser execution. The next runbook failed on `test-results/.last-run.json` even with video, screenshots and tracing disabled. Formatting that generated file is not a fix; Playwright rewrites it.

## Watch out
Re-run the entire published command with the ordinary browser output still present. The second pass must lint source and the README without trying to format generated files.
