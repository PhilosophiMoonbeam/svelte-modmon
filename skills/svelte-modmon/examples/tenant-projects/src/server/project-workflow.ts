import type { SQL } from 'bun';
import { recordProjectCreated } from '#audit/server';
import type { Actor } from '#identity/server';
import { withTenant } from '#lib/server/tenant-transaction.ts';
import { type ProjectSummary, parseProjectTitle } from '#projects';
import {
	insertProject,
	listProjects as listTenantProjects,
} from '#projects/server';

type CreateProjectResult =
	| { kind: 'forbidden' }
	| { kind: 'invalid-title' }
	| { kind: 'created'; project: ProjectSummary };

export function listProjects(db: SQL, actor: Actor): Promise<ProjectSummary[]> {
	const { tenantId } = actor;
	return withTenant(db, tenantId, (tx) => listTenantProjects(tx, tenantId));
}

export async function createProject(
	db: SQL,
	actor: Actor,
	input: unknown,
): Promise<CreateProjectResult> {
	if (actor.role !== 'editor') return { kind: 'forbidden' };

	const title = parseProjectTitle(input);
	if (title === null) return { kind: 'invalid-title' };

	const { id, tenantId } = actor;
	const project = await withTenant(db, tenantId, async (tx) => {
		const created = await insertProject(tx, tenantId, title);
		await recordProjectCreated(tx, tenantId, created.id, id);
		return created;
	});
	return { kind: 'created', project };
}
