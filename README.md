# svelte-modmon

An [Agent Skill](https://agentskills.io/specification) for designing, evolving, and reviewing a SaaS modular monolith with Svelte 5, SvelteKit 3, Bun, and Biome. Keep one deployable by default: separate business capabilities through explicit module interfaces, not network boundaries. The [skill entry point](skills/svelte-modmon/SKILL.md) gives the working procedure and directs the agent to only the references needed for the task. This repository provides architecture guidance, not an application scaffold or an authentication library.

The [runnable tenant-projects example](skills/svelte-modmon/examples/tenant-projects/README.md) shows tenant-scoped page loads, native form actions, and an atomic project-and-audit write against disposable PostgreSQL.

## Install from a local checkout

Run from a clean checkout root, before generating any example build outputs. Use the skills directory your agent scans; `~/.agents/skills` is a common user-level location. Keep the entire `svelte-modmon` skill together: `SKILL.md`, `references/`, and `examples/`, including the example's lockfile.

```sh
skill_dir="$HOME/.agents/skills/svelte-modmon"
mkdir -p "$(dirname "$skill_dir")" &&
  mkdir "$skill_dir" &&
  cp -R skills/svelte-modmon/. "$skill_dir/"
```

The command stops if that skill directory already exists. For an upgrade, replace the installed skill with the updated files as a unit. Start a new agent session if skills are discovered at startup, then name `svelte-modmon` or give it a matching task:

> Use svelte-modmon to review tenant-scoped project creation in this SvelteKit modular monolith. Trace the form action to the database and identify the check that would prove a caller cannot create a project for a different tenant.

## Validate

After installing [skills-ref](https://github.com/agentskills/agentskills/tree/main/skills-ref), run this against the installed directory using the `skill_dir` from above:

```sh
skills-ref validate "$skill_dir"
```

The validator checks the skill format and naming. Separately, verify that the reference links and the tenant-projects example link in `SKILL.md` resolve from the installed directory. Try the prompt above in the agent: it should load the skill, select references for the request and tenant boundary, and give a concrete check or identify what evidence is missing.

## Provenance

The [Gemini kickoff research](https://share.gemini.google/hHPjVWrFky0B) informed the initial scope and assumed Node.js. This skill adapts the guidance to Bun and uses Biome for supported lint and format checks. Current primary documentation for the versions in use takes precedence over the kickoff research and over stale guidance here.
