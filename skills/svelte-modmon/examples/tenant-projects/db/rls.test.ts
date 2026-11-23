import { afterAll, expect, test } from 'bun:test';
import { SQL, type TransactionSQL } from 'bun';
import type { Actor } from '#identity/server';
import { withTenant } from '#lib/server/tenant-transaction.ts';
import { createProject } from '#workflow/projects';

const { DATABASE_URL, ADMIN_DATABASE_URL } = Bun.env;
if (!DATABASE_URL || !ADMIN_DATABASE_URL) {
	throw new Error(
		'Set DATABASE_URL and ADMIN_DATABASE_URL for the same disposable PostgreSQL database',
	);
}

const runtime = new SQL({ url: DATABASE_URL, max: 1 });
const admin = new SQL({ url: ADMIN_DATABASE_URL, max: 1 });
const tenantA = crypto.randomUUID();
const tenantB = crypto.randomUUID();
const poolTenant = crypto.randomUUID();
const workflowTenant = crypto.randomUUID();

const projectPolicyError = {
	errno: '42501',
	message: expect.stringMatching(
		/new row violates row-level security policy for table "projects"/,
	),
};

afterAll(async () => {
	try {
		await admin.begin(async (tx) => {
			await tx`
				DELETE FROM audit.project_events
				WHERE tenant_id IN (${tenantA}, ${tenantB}, ${poolTenant}, ${workflowTenant})
			`;
			await tx`
				DELETE FROM projects.projects
				WHERE tenant_id IN (${tenantA}, ${tenantB}, ${poolTenant}, ${workflowTenant})
			`;
		});
	} finally {
		await Promise.all([runtime.close(), admin.close()]);
	}
});

test('runtime role can see and modify only projects in the bound tenant', async () => {
	const a = { id: crypto.randomUUID(), title: 'Tenant A project' };
	const b = { id: crypto.randomUUID(), title: 'Tenant B project' };
	await admin`
		INSERT INTO projects.projects (tenant_id, id, title)
		VALUES (${tenantA}, ${a.id}, ${a.title}), (${tenantB}, ${b.id}, ${b.title})
	`;

	await withTenant(runtime, tenantA, async (tx) => {
		const [role] = await tx`
			SELECT session_user AS login_role, current_user AS effective_role,
			       rolsuper, rolbypassrls,
			       NOT EXISTS (
			           SELECT FROM pg_class
			           WHERE oid IN ('projects.projects'::regclass, 'audit.project_events'::regclass)
			             AND pg_has_role(current_user, relowner, 'MEMBER')
			       ) AS nonowner,
			       row_security_active('projects.projects') AS projects_rls,
			       row_security_active('audit.project_events') AS audit_rls,
			       has_table_privilege(current_user, 'projects.projects', 'INSERT') AS can_insert,
			       has_column_privilege(current_user, 'projects.projects', 'tenant_id', 'UPDATE') AS can_reassign
			FROM pg_roles WHERE rolname = current_user
		`;
		expect(role).toEqual({
			login_role: 'modmon_app',
			effective_role: 'modmon_app',
			rolsuper: false,
			rolbypassrls: false,
			nonowner: true,
			projects_rls: true,
			audit_rls: true,
			can_insert: true,
			can_reassign: true,
		});
		expect([...(await tx`SELECT id, title FROM projects.projects`)]).toEqual([
			a,
		]);
		expect(
			await tx`SELECT id FROM projects.projects WHERE id = ${b.id}`,
		).toHaveLength(0);

		const revised = 'Revised tenant A project';
		const own = await tx`
			UPDATE projects.projects SET title = ${revised} WHERE id = ${a.id} RETURNING id, title
		`;
		expect([...own]).toEqual([{ id: a.id, title: revised }]);
		const foreign = await tx`
			UPDATE projects.projects SET title = ${revised} WHERE id = ${b.id} RETURNING id, title
		`;
		expect(foreign).toHaveLength(0);
	});

	await expect(
		withTenant(runtime, tenantA, async (tx) => {
			await tx`INSERT INTO projects.projects (tenant_id, title) VALUES (${tenantB}, 'Wrong tenant')`;
		}),
	).rejects.toMatchObject(projectPolicyError);
	await expect(
		withTenant(runtime, tenantA, async (tx) => {
			await tx`UPDATE projects.projects SET tenant_id = ${tenantB} WHERE id = ${a.id}`;
		}),
	).rejects.toMatchObject(projectPolicyError);

	await withTenant(runtime, tenantB, async (tx) => {
		expect([...(await tx`SELECT id, title FROM projects.projects`)]).toEqual([
			b,
		]);
		expect(
			await tx`SELECT id FROM projects.projects WHERE id = ${a.id}`,
		).toHaveLength(0);
	});
});

async function readScope(tx: TransactionSQL) {
	const [scope] = await tx<{ pid: number; tenant: string | null }[]>`
		SELECT pg_backend_pid() AS pid, nullif(current_setting('app.tenant_id', true), '') AS tenant
	`;
	if (!scope) throw new Error('Expected a backend and tenant setting');
	return scope;
}

async function expectUnbound(pid: number) {
	await runtime.begin(async (tx) => {
		expect(await readScope(tx)).toEqual({ pid, tenant: null });
		expect(await tx`SELECT id FROM projects.projects`).toHaveLength(0);
	});
}

test('the same backend loses tenant scope after commit and database rollback', async () => {
	const committedId = crypto.randomUUID();
	const pid = await withTenant(runtime, poolTenant, async (tx) => {
		const scope = await readScope(tx);
		expect(scope.tenant).toBe(poolTenant);
		await tx`
			INSERT INTO projects.projects (tenant_id, id, title)
			VALUES (${poolTenant}, ${committedId}, 'Commits before release')
		`;
		return scope.pid;
	});
	await expectUnbound(pid);

	await expect(
		withTenant(runtime, poolTenant, async (tx) => {
			expect(await readScope(tx)).toEqual({ pid, tenant: poolTenant });
			await tx`
				INSERT INTO projects.projects (tenant_id, title) VALUES (${poolTenant}, 'Rolls back')
			`;
			await tx`SELECT 1 / 0`;
		}),
	).rejects.toMatchObject({ errno: '22012' });
	await expectUnbound(pid);

	await withTenant(runtime, poolTenant, async (tx) => {
		expect([...(await tx`SELECT id FROM projects.projects`)]).toEqual([
			{ id: committedId },
		]);
	});
});

async function readWorkflowState() {
	return await admin.begin(async (tx) => {
		const projects = await tx`
			SELECT id, title FROM projects.projects WHERE tenant_id = ${workflowTenant}
		`;
		const events = await tx`
			SELECT project_id, actor_id FROM audit.project_events WHERE tenant_id = ${workflowTenant}
		`;
		return { projects: [...projects], events: [...events] };
	});
}

test('create denies invalid writes and commits the project and audit event together', async () => {
	const editor: Actor = {
		id: crypto.randomUUID(),
		tenantId: workflowTenant,
		role: 'editor',
	};
	const viewer: Actor = { ...editor, id: crypto.randomUUID(), role: 'viewer' };
	expect(await createProject(runtime, viewer, 'Viewer cannot create')).toEqual({
		kind: 'forbidden',
	});
	expect(await createProject(runtime, editor, '   ')).toEqual({
		kind: 'invalid-title',
	});
	expect(await readWorkflowState()).toEqual({ projects: [], events: [] });

	// Only the audit INSERT consumes actor.id; fail there after the project INSERT.
	await expect(
		createProject(
			runtime,
			{ ...editor, id: 'not-a-uuid' },
			'Project must roll back',
		),
	).rejects.toMatchObject({
		errno: '22P02',
		message: expect.stringMatching(/invalid input syntax for type uuid/),
	});
	expect(await readWorkflowState()).toEqual({ projects: [], events: [] });

	const result = await createProject(runtime, editor, '  Editor project  ');
	if (result.kind !== 'created')
		throw new Error(`Expected project creation, got ${result.kind}`);
	expect(result.project).toEqual({
		id: expect.any(String),
		title: 'Editor project',
	});
	expect(await readWorkflowState()).toEqual({
		projects: [result.project],
		events: [{ project_id: result.project.id, actor_id: editor.id }],
	});
});
