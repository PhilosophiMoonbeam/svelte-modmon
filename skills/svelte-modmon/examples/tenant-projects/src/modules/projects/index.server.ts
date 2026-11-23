import type { TransactionSQL } from 'bun';
import type { ProjectSummary } from './index.ts';

export async function listProjects(
	tx: TransactionSQL,
	tenantId: string,
): Promise<ProjectSummary[]> {
	return await tx<ProjectSummary[]>`
		SELECT id, title
		FROM projects.projects
		WHERE tenant_id = ${tenantId}
		ORDER BY title, id
	`;
}

export async function insertProject(
	tx: TransactionSQL,
	tenantId: string,
	title: string,
): Promise<ProjectSummary> {
	const [project] = await tx<ProjectSummary[]>`
		INSERT INTO projects.projects (tenant_id, title)
		VALUES (${tenantId}, ${title})
		RETURNING id, title
	`;
	if (!project) throw new Error('Project insert returned no row');
	return project;
}
