# Tenant projects

One SvelteKit 3 page: an editor lists and creates projects in one tenant; a viewer lists projects in another. Creating a project writes the project and its audit row in one PostgreSQL transaction. This is a boundary example, not an application scaffold or an authentication system.

| To trace                                                     | Open                                                                                                                                                                                                                             |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How a request finds its actor and reaches a server operation | [Request hook](src/hooks.server.ts), [identity facade](src/modules/identity/index.server.ts), [page load and form actions](src/routes/+page.server.ts)                                                                           |
| How the page renders with or without JavaScript              | [Page and enhanced forms](src/routes/+page.svelte)                                                                                                                                                                               |
| How an editor creates a project and audit row atomically     | [Project workflow](src/server/project-workflow.ts), [public title parser and DTO](src/modules/projects/index.ts), [projects](src/modules/projects/index.server.ts) and [audit](src/modules/audit/index.server.ts) server facades |
| What clients and server modules may import                   | [Named imports and scripts](package.json), [dependency rules](dependency-cruiser.cjs)                                                                                                                                            |
| How tenant scope is bound, enforced, and tested              | [Transaction helper](src/lib/server/tenant-transaction.ts), [tables, grants, and RLS policies](db/schema.sql), [database tests](db/rls.test.ts)                                                                                  |

## Run the built app locally

Use Bun **1.4+**, Bash, and a local Docker Engine **28+** (or Docker Desktop with that engine). From this example directory, paste the whole block into Bash. Use a free app port; the default is `4173`, overridable with `APP_PORT`. The database port is assigned by Docker and published only on IPv4 loopback.

The block registers cleanup before starting one uniquely named and labeled `postgres:18-alpine` container. CPU, memory, database storage, logs, and the readiness wait are bounded; no persistent database volume is needed. Repeat runs reuse this directory, its checked-in [Bun lockfile](bun.lock), and the normal Bun and Docker caches. Do not put sample credentials in `.env` files.

```bash
(
  set +x
  set -euo pipefail
  unset ADMIN_DATABASE_URL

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
    --env POSTGRES_PASSWORD --env POSTGRES_DB=modmon postgres:18-alpine >/dev/null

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
  export DATABASE_URL="postgresql://modmon_app:${app_password}@127.0.0.1:${db_port}/modmon"

  bun install --frozen-lockfile
  bun run check
  bun run lint
  bun run deps:check
  ADMIN_DATABASE_URL="$admin_url" bun run test:db
  bun run --bun build
  seed_tokens=$(ADMIN_DATABASE_URL="$admin_url" bun run db:seed)

  printf '\nLocal demo tokens (do not share):\n%s\n\n' "$seed_tokens"
  printf 'Open http://localhost:%s/ and press Ctrl-C here when finished.\n' "$app_port"
  HOST=127.0.0.1 PORT="$app_port" ORIGIN="http://localhost:$app_port" bun ./build
)
```

The Docker run provisions `postgres` as the disposable superuser and gives `modmon_app` the application privileges defined in `db/schema.sql` without ownership. `DATABASE_URL` is the runtime URL. `ADMIN_DATABASE_URL` points to the disposable superuser for seeding and test setup/cleanup under `FORCE ROW LEVEL SECURITY`. It is never passed to the serving process. Never run those commands against a shared database.

If you already have a dedicated disposable PostgreSQL 18 database, create the same non-owner runtime login with a fresh password and load `db/schema.sql` as the disposable superuser. In a subshell, unset `ADMIN_DATABASE_URL`, set `admin_url` to the superuser URL, export `DATABASE_URL` for `modmon_app`, set `app_port`, and run from `bun install` through `bun ./build`. Dispose of that database separately.

`bun ./build` starts the adapter artifact, not Vite preview. Use the printed `http://localhost:…` URL, not `http://127.0.0.1:…`: `ORIGIN` must match the browser origin for form POSTs. Plaintext HTTP is for loopback only. In production, use HTTPS behind a trusted reverse proxy and configure `ORIGIN` to the public HTTPS origin.

Ctrl-C stops the app and runs the cleanup trap. If the shell or Docker daemon is killed before cleanup, inspect the printed name and `svelte-modmon.run` label; remove only the matching inactive sample container, not shared resources.

## See the two roles and native forms

The [seed script](db/seed.ts) outputs one JSON object with `editorToken` and `viewerToken`. Use the values only in this local browser session. Do not post them, commit them, or include them in screenshots or logs. They expire after one hour. The sign-in form imports an already issued demo token; it does not authenticate a user or issue production credentials. Sign-out clears the browser cookie but does not revoke the issued token.

1. Disable JavaScript and open the printed origin. While signed out, expect no projects. Paste the `editorToken` value into the sign-in form and submit. Expect `Amber field notes`, not `Indigo field notes`.
2. Create a project with a new title. Expect a native POST to return to the project list with the new title. Reload to check that it persisted. Sign out and confirm the list is no longer shown.
3. Sign in with `viewerToken`. Expect `Indigo field notes`, neither editor title, and no create form. This demonstrates the rendered UI, not authorization by hiding a control: `test:db` exercises viewer denial, cross-tenant reads and writes, reuse of a pooled connection, and rollback when the audit write fails.
4. Re-enable JavaScript, reload, and repeat the relevant actions with a different title. Expect the same results with `use:enhance` active.
