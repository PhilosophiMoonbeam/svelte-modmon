# Persistence and tenant isolation

Default: one PostgreSQL database and one [Bun SQL](https://bun.com/docs/runtime/sql) pool per application process. Share the pool through server-only composition; budget connections across all web and worker replicas. Modules own their tables, SQL, migrations, and invariants. A schema per module can make ownership visible, but a schema name is not an access boundary. Other modules call the owning module's server facade, not its tables or repository. Return explicit DTOs; do not export row types, ORM models, or raw query results.

## Transactions and keys

- Let the application use case own the unit of work. Pass the transaction handle to participating server operations, including operations in another module. Do not let a repository silently acquire a second connection. Keep transactions short; keep network calls outside them and use a transactional outbox when publishing must follow a committed write.
- Start with PostgreSQL's `READ COMMITTED`. Use constraints and atomic statements for invariants; use row locks for coordinated read-modify-write. Use `REPEATABLE READ` when a stable snapshot is required and `SERIALIZABLE` when correctness depends on concurrent transactions behaving as if run in order. Retry serialization failures by rerunning the entire unit of work, including tenant setup, not just the last statement. See [transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html).
- Make `tenant_id uuid NOT NULL` part of tenant-owned identity. For example: `PRIMARY KEY (tenant_id, id)`, `UNIQUE (tenant_id, slug)`, and `FOREIGN KEY (tenant_id, project_id) REFERENCES projects.project (tenant_id, id)`. A foreign key on `project_id` alone can accept a parent in another tenant even when RLS hides that parent. Use deliberately global keys only for genuinely global invariants; review any cross-module FK as a schema dependency with both owners.
- PKs and unique constraints create indexes; PostgreSQL does not automatically index referencing FK columns. Start from real filters, joins, sort order, and parent deletes or updates. Inspect `EXPLAIN (ANALYZE, BUFFERS)` for representative reads as the runtime role with tenant context and representative data. Use the plan to choose indexes, not a fixed tenant-count threshold. See [constraints](https://www.postgresql.org/docs/current/ddl-constraints.html) and [using EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html).

## Row-level security

RLS is defense in depth against missing tenant predicates, not authorization. Resolve and authorize the tenant UUID for the operation in trusted server code. Never treat an ID from a URL, header, form, or job payload as authorization. A custom setting is writable by the database session: do not expose arbitrary SQL or accept caller-supplied SQL text.

Run the following migration fragment for an existing `projects.project` table with `tenant_id uuid NOT NULL`. The provisioned `app_runtime` role must be a non-owner, `NOSUPERUSER NOBYPASSRLS`, with no membership path to owners or privileged roles. The separate migration/owner identity is not used by application traffic.

```sql
ALTER TABLE projects.project ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects.project FORCE ROW LEVEL SECURITY;

CREATE POLICY project_tenant ON projects.project
  FOR ALL TO app_runtime
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
```

`USING` filters existing rows, including update and delete targets; `WITH CHECK` rejects inserts and new row values from updates outside the scope. An unset setting can read as `NULL` and a previously set custom setting can read as an empty string after transaction end. Both produce SQL `NULL` here, which does not pass the policy. An invalid nonempty UUID fails with an error. Review all policies on the table: permissive policies combine with `OR`, so a broader policy can defeat this one. See [row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) and [configuration functions](https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADMIN-SET).

Use `tx` for every tenant query in the unit of work, including reads and worker operations. Do not set tenant state on a pooled session or call the root pool from inside the callback. Session-level state can survive reuse; a local setting restores any prior session value rather than clearing it. Never establish a session, role, or database default for `app.tenant_id`. Workers resolve an authorized scope per job and open a separate unit of work per tenant. Retain existing Drizzle only with a PostgreSQL driver that supports the chosen runtime and transactional API: execute parameterized context setup and all Drizzle queries on the same transaction handle, not in separate Bun SQL and ORM transactions.

## Roll out without an unprotected window

Use one ordered migration stream, with each change owned by its module. For a new table, install tenant-qualified constraints, RLS, policies, and narrow runtime grants in the same migration before granting runtime access. For an existing table, expand compatibly, deploy writers that preserve tenant attribution, backfill from authoritative data, then validate and contract after old writers are gone. Keep existing isolation in force during the transition. Use scoped batches or an explicitly authorized, separate maintenance identity for backfill; `FORCE` also subjects the owner to RLS. Cut over grants and policy together, only when rows are attributable and all tenant access sets context. Remove obsolete columns and privileges after the cutover is stable.

Rehearse upgrades on a populated copy of the previous schema, not just a fresh install. Before cutover, compare backfilled tenant IDs with the authoritative mapping and reconcile missing or ambiguous rows; successful writes do not prove old rows are valid. Finish any staged `NOT VALID` checks or foreign keys with [`VALIDATE CONSTRAINT`](https://www.postgresql.org/docs/current/sql-altertable.html#SQL-ALTERTABLE-DESC-VALIDATE-CONSTRAINT). Recheck policies, ownership, and effective grants on replacement tables and retained legacy access paths.

Grant only necessary schema `USAGE` and table DML privileges. Audit inherited and `PUBLIC` grants and default privileges. Do not grant runtime ownership, DDL, `TRUNCATE`, or unneeded `REFERENCES`: table-wide operations such as `TRUNCATE` and `REFERENCES` are not governed by RLS. Uniqueness and referential-integrity checks can inspect hidden rows; scope keys by tenant and do not send raw constraint errors to callers. See [privileges](https://www.postgresql.org/docs/current/ddl-priv.html).

From the deployed runtime login, check `session_user` and `current_user`, then inspect transitive memberships for inherited owner privileges and paths that allow `SET ROLE` to an owner, migrator, superuser, or `BYPASSRLS` role. A safe `current_user` at login alone does not rule out role assumption. See [role membership](https://www.postgresql.org/docs/current/role-membership.html).

Qualify SQL with the module schema. For a view over tenant data, prefer `WITH (security_invoker = true)` so underlying permissions and policies use the caller; ordinary views default to their owner's underlying permissions and policies. A view is not a substitute for base-table RLS. Prefer invoker functions. Treat each `SECURITY DEFINER` function as a privileged interface: use a least-privileged owner, set a trusted `search_path` with `pg_temp` last, and revoke default `PUBLIC` execution in the same migration before granting access selectively. See [CREATE VIEW](https://www.postgresql.org/docs/current/sql-createview.html) and [CREATE FUNCTION](https://www.postgresql.org/docs/current/sql-createfunction.html#SQL-CREATEFUNCTION-SECURITY).

Review the actual owner, options, and grants of each exposed view, including nested views and functions it calls. For definer functions, check the owner's effective privileges, the stored `search_path`, and who can execute the deployed signature; replacing a view or function does not reset its owner or grants. Exercise the actual entry point as the runtime login with no scope and with two known tenant scopes; verify only intended rows and side effects.

## Audit the tenant transaction lifecycle

Follow the shipped `tenant-projects` example end to end:

1. **Authorize the UUID.** The [request hook](../examples/tenant-projects/src/hooks.server.ts) resolves the actor from an [unexpired server-side session](../examples/tenant-projects/src/modules/identity/index.server.ts). The [project workflow](../examples/tenant-projects/src/server/project-workflow.ts) takes the tenant UUID from that actor and requires an editor for creation; the form supplies a title, not a tenant.
2. **Bind and query on one transaction.** [`withTenant`](../examples/tenant-projects/src/lib/server/tenant-transaction.ts) checks UUID syntax, opens `db.begin`, and binds the UUID as a Bun SQL parameter in `set_config('app.tenant_id', …, true)`. The final `true` makes the setting transaction-local. The workflow uses that same `tx` for project and audit writes.
3. **Enforce RLS under runtime privileges.** The [example schema](../examples/tenant-projects/db/schema.sql) enables and forces RLS on projects and audit events, with explicit grants to non-owner `modmon_app`. The [runtime-role test](../examples/tenant-projects/db/rls.test.ts) checks role, privileges, and active RLS, then shows tenant-only reads without an application predicate and policy rejection of cross-tenant writes. The example's project `UPDATE` grant exists to test the policy, not for production list/create traffic.
4. **Prove scope expires on reuse.** The same test file uses a one-connection Bun SQL pool and matches `pg_backend_pid()` across transactions. After commit and again after a database error rolls back a scoped write, a fresh unbound transaction on that backend sees a null-normalized tenant setting and no visible projects. A final scoped read sees the committed row but not the rolled-back write.

Use the [real PostgreSQL gate](verification.md#real-postgresql-gate) to extend these checks to your own runtime grants, tenant tables, and entry points, including workers. Also test that an unscoped insert fails the policy where the runtime role has `INSERT`.
