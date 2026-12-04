# svelte-modmon

An [Agent Skill](https://agentskills.io/specification) for designing, evolving, and reviewing a SaaS modular monolith with Svelte 5, SvelteKit 3, Bun, and Biome. Keep one deployable by default: separate business capabilities through explicit module interfaces, not network boundaries. The [skill entry point](skills/svelte-modmon/SKILL.md) routes the agent to the references needed for the task. This is architecture guidance, not an app scaffold, a general UI guide, or a production authentication solution.

The [runnable tenant-projects example](skills/svelte-modmon/examples/tenant-projects/README.md) has two complementary checks. Chromium exercises native and enhanced form submissions against the built Bun adapter, checking editor persistence, direct anonymous and viewer denial, and tenant-specific SSR responses. Disposable PostgreSQL checks exercise row-level security under the runtime role, scope cleanup on a reused connection, and project-and-audit rollback. This proves the local fixture path for one editor and one viewer in different tenants, not production authentication or a deployed proxy or cache.

## Install

```sh
bunx --bun skills@latest add https://github.com/PhilosophiMoonbeam/svelte-modmon/tree/main/skills/svelte-modmon
```

To install a fixed version, replace `main` in the URL with a tag from [GitHub Releases](https://github.com/PhilosophiMoonbeam/svelte-modmon/releases). Each release also provides a standalone `svelte-modmon.tar.gz` and its SHA-256 checksum so you can verify and unpack the skill without cloning the repository.

## Validate

Use [`skills-ref validate`](https://github.com/agentskills/agentskills/tree/main/skills-ref) on the installed `svelte-modmon` directory.

This checks metadata and naming, not link targets or agent discovery. From the installed `SKILL.md`, check that all eight reference links and the tenant-projects example link resolve. Start a new agent session if it discovers skills at startup. Try one of these prompts in the target app's checkout; the agent should discover `svelte-modmon`, open only the relevant references, and identify concrete checks or missing evidence.

- **Feature and migration:** “Use `svelte-modmon` to move our existing project-create endpoint behind the Projects facade and add a native page form. Keep both callers on one write path until the old endpoint is ready to retire. Show what would justify a remote function instead.”
- **Tenant review, no edits:** “Use `svelte-modmon` to review project reads and writes through a tenant switch. Trace verified scope from ingress to the database. Name a direct denial check with unchanged persisted state and a check for stale client data.”
- **Deploy proof:** “Use `svelte-modmon` to assess whether our Bun release is ready. Separate compiler, import-graph, browser and PostgreSQL evidence from proof of the staged artifact, real ingress and rollback.”

## Provenance

The [Gemini kickoff research](https://share.gemini.google/hHPjVWrFky0B) informed the initial scope and assumed Node.js. The review covered both the report text and its rendered tenant transaction lifecycle. This skill uses Bun instead of the research's Node setup and Biome for supported lint and format checks. Current primary documentation for the versions in use takes precedence over the kickoff research and stale guidance here.
