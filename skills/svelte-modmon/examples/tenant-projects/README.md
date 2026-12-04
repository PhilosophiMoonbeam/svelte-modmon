# Tenant projects

One SvelteKit 3 page: an editor lists and creates projects in one tenant; a viewer lists projects in another. Creating a project writes the project and its audit row in one PostgreSQL transaction. This is a boundary example, not an application scaffold or an authentication system.

| To trace                                                     | Open                                                                                                                                                                                                                             |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How a request finds its actor and reaches a server operation | [Request hook](src/hooks.server.ts), [identity facade](src/modules/identity/index.server.ts), [page load and form actions](src/routes/+page.server.ts), [server composition facade](src/server/project-page.server.ts)           |
| How the page renders with or without JavaScript              | [Page and enhanced forms](src/routes/+page.svelte)                                                                                                                                                                               |
| How an editor creates a project and audit row atomically     | [Project workflow](src/server/project-workflow.ts), [public title parser and DTO](src/modules/projects/index.ts), [projects](src/modules/projects/index.server.ts) and [audit](src/modules/audit/index.server.ts) server facades |
| What clients and server modules may import                   | [Named imports and scripts](package.json), [dependency rules](dependency-cruiser.cjs)                                                                                                                                            |
| How tenant scope is bound, enforced, and tested              | [Transaction helper](src/lib/server/tenant-transaction.ts), [tables, grants, and RLS policies](db/schema.sql), [database tests](db/rls.test.ts)                                                                                  |
| What the built app proves in Chromium                        | [Playwright config](playwright.config.ts), [browser spec](tests/projects.spec.ts)                                                                                                                                                |

## Run the built app locally

Use Bun **1.4+**, Bash, and a local Docker Engine **28+** (or Docker Desktop with that engine). From this example directory, paste the whole block into Bash. Use a free app port; the default is `4173`, overridable with `APP_PORT`. The database port is assigned by Docker and published only on IPv4 loopback.

The block registers cleanup before starting one uniquely named and labeled `postgres:19.0-alpine` container. The patch pin avoids reusing a stale local image behind a moving tag. CPU, memory, database storage, logs, and the readiness wait are bounded. The script creates a fresh database; it does not upgrade an existing data directory. Repeat runs reuse this directory, its checked-in [Bun lockfile](bun.lock), and the normal Bun and Docker caches. Do not put sample credentials in `.env` files.

By default the block opens a manual session. For the automated proof, export `MODMON_BROWSER=1` before pasting the same block. It installs Playwright's bundled Chromium with `bun run --bun playwright install chromium` after the frozen dependency install. To use already installed Google Chrome instead, also export `MODMON_BROWSER_CHANNEL=chrome` (leave it unset for bundled Chromium). The browser needs its host OS libraries; if they are missing on a supported Linux host, install them with `bun run --bun playwright install-deps chromium` after installing the example dependencies.

```bash
(
  set +x
  set -euo pipefail
  unset ADMIN_DATABASE_URL DATABASE_URL MODMON_EDITOR_TOKEN MODMON_VIEWER_TOKEN

  random_hex() {
    bun -e 'console.log(Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("hex"))'
  }
  run_id=$(random_hex)
  db="svelte-modmon-pg-${run_id:0:12}"
  admin_password=$(random_hex)
  app_password=$(random_hex)
  app_port=${APP_PORT:-4173}

  cleanup() {
    local owner
    owner=$(docker inspect --format '{{index .Config.Labels "svelte-modmon.run"}}' "$db" 2>/dev/null) || return 0
    if [[ "$owner" == "$run_id" ]]; then
      docker rm --force --volumes "$db" >/dev/null
    fi
  }
  trap cleanup EXIT
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 143' TERM

  printf 'Starting disposable PostgreSQL container %s\n' "$db"
  POSTGRES_PASSWORD="$admin_password" docker run --detach --rm \
    --name "$db" --label "svelte-modmon.run=$run_id" \
    --publish 127.0.0.1::5432 \
    --cpus=1 --memory=512m --tmpfs /var/lib/postgresql:rw,size=256m \
    --log-driver=local --log-opt max-size=5m --log-opt max-file=2 \
    --env POSTGRES_PASSWORD --env POSTGRES_DB=modmon postgres:19.0-alpine >/dev/null

  for attempt in {1..30}; do
    if docker exec "$db" pg_isready -q -t 1 -h 127.0.0.1 -U postgres -d modmon; then
      break
    fi
    if (( attempt == 30 )); then
      printf 'PostgreSQL did not become ready\n' >&2
      exit 1
    fi
    sleep 1
  done

  APP_PASSWORD="$app_password" docker exec --interactive --env APP_PASSWORD "$db" \
    psql -X -U postgres -d modmon -v ON_ERROR_STOP=1 <<'SQL'
\getenv runtime_password APP_PASSWORD
CREATE ROLE modmon_app LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'runtime_password';
SQL
  docker exec --interactive "$db" psql -X -U postgres -d modmon -v ON_ERROR_STOP=1 < db/schema.sql

  binding=$(docker port "$db" 5432/tcp)
  db_port=${binding##*:}
  admin_url="postgresql://postgres:${admin_password}@127.0.0.1:${db_port}/modmon"
  database_url="postgresql://modmon_app:${app_password}@127.0.0.1:${db_port}/modmon"

  bun install --frozen-lockfile
  bun run check
  bun run lint
  bun run deps:check
  DATABASE_URL="$database_url" ADMIN_DATABASE_URL="$admin_url" bun run test:db
  BUN_OPTIONS=--no-env-file bun run --bun build
  seed_tokens=$(ADMIN_DATABASE_URL="$admin_url" bun run db:seed)

  if [[ ${MODMON_BROWSER:-0} == 1 ]]; then
    if [[ -z ${MODMON_BROWSER_CHANNEL:-} ]]; then
      bun run --bun playwright install chromium
    fi
    browser_tokens=$(bun -e '
      try {
        const { editorToken, viewerToken } = JSON.parse(await Bun.stdin.text());
        if (![editorToken, viewerToken].every(
          (token) => typeof token === "string" && /^\S+$/.test(token)
        )) throw new Error();
        console.log(`${editorToken}\t${viewerToken}`);
      } catch {
        console.error("Seed did not produce valid browser fixture tokens");
        process.exit(1);
      }
    ' <<< "$seed_tokens")
    IFS=$'\t' read -r editor_token viewer_token <<< "$browser_tokens"
    DATABASE_URL="$database_url" APP_PORT="$app_port" \
      MODMON_EDITOR_TOKEN="$editor_token" MODMON_VIEWER_TOKEN="$viewer_token" \
      bun run test:browser
  else
    printf '\nLocal demo tokens (do not share):\n%s\n\n' "$seed_tokens"
    printf 'Open http://localhost:%s/ and press Ctrl-C here when finished.\n' "$app_port"
    DATABASE_URL="$database_url" HOST=127.0.0.1 PORT="$app_port" ORIGIN="http://localhost:$app_port" bun ./build
  fi
)
```

The Docker run provisions `postgres` as the disposable superuser and gives `modmon_app` the application privileges defined in `db/schema.sql` without ownership. `DATABASE_URL` is the runtime URL. `ADMIN_DATABASE_URL` points to the disposable superuser for seeding and test setup/cleanup under `FORCE ROW LEVEL SECURITY`. It is never passed to the serving process. Never run those commands against a shared database.

If you already have a dedicated disposable PostgreSQL 18 or 19 database, create the same non-owner runtime login with a fresh password and load `db/schema.sql` as the disposable superuser. In a subshell, unset `ADMIN_DATABASE_URL`, `DATABASE_URL`, `MODMON_EDITOR_TOKEN`, and `MODMON_VIEWER_TOKEN`; set `admin_url`, `database_url`, and `app_port`; then run the commands from `bun install` through the end of the mode branch. Dispose of that database separately.

`bun ./build` starts the adapter artifact, not Vite preview. Use the printed `http://localhost:…` URL, not `http://127.0.0.1:…`: `ORIGIN` must match the browser origin for form POSTs. Plaintext HTTP is for loopback only. In production, use HTTPS behind a trusted reverse proxy and configure `ORIGIN` to the public HTTPS origin.

The automated run exits without displaying the fixture tokens. Success, failure, or Ctrl-C in either mode runs the same cleanup trap. If the shell or Docker daemon is killed before cleanup, inspect the printed name and `svelte-modmon.run` label; remove only the matching inactive sample container, not shared resources.

## Try the two roles manually

The [seed script](db/seed.ts) outputs one JSON object with `editorToken` and `viewerToken`. Use the values only in this local browser session. Do not post them, commit them, or include them in screenshots or logs. They expire after one hour. The sign-in form imports an already issued demo token; it does not authenticate a user or issue production credentials. Sign-out clears the browser cookie but does not revoke the issued token.

1. Disable JavaScript and open the printed origin. While signed out, expect no projects. Paste the `editorToken` value into the sign-in form and submit. Expect `Amber field notes`, not `Indigo field notes`.
2. Create a project with a new title. Expect a native POST to return to the project list with the new title. Reload to check that it persisted. Sign out and confirm the list is no longer shown.
3. Sign in with `viewerToken`. Expect `Indigo field notes`, neither editor title, and no create form. The missing form is a UI check, not an authorization check.
4. Re-enable JavaScript, reload, and repeat with a different title. The create form submits natively until hydration attaches `enhance`; once attached, it submits without a document navigation. The results should be the same. Sign-in and sign-out remain native forms.

## What the automated proof covers

[Playwright](playwright.config.ts) starts and stops `bun run start` against the built adapter. It binds to IPv4 loopback, uses `http://localhost:$APP_PORT` for readiness, the browser, and `ORIGIN`, and refuses to reuse a running server. The start command strips the admin URL and both fixture tokens; the app connects with the non-owner runtime URL.

- **Native vs. enhanced:** The [spec](tests/projects.spec.ts) runs with JavaScript off and on. It waits for the create form's enhancement marker in the JavaScript run. Both paths show the invalid-title error (`400`) and persist a valid editor create across reload. Native POSTs navigate (`303` for a valid create); enhanced POSTs do not (`200` for a valid create).
- **Unauthorized writes:** Direct same-origin create POSTs from an anonymous client and from a signed-in viewer return `401` and `403`, respectively. Their attempted titles are absent from the inspected responses and reloads; the viewer also has no create form. The proof does not inspect database rows or audits for those requests.
- **Cross-tenant reads:** Reloaded SSR documents and rendered project lists show each tenant's seeded title, not the other's, and the editor's new title stays out of the viewer's list. The inspected HTML responses use `private, no-store` and exclude the fixture tokens and runtime URL. This is not a browser test of cross-tenant writes, pooled connection reuse, or audit rollback; `test:db` covers those boundaries.
