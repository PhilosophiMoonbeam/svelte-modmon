import type { TransactionSQL } from 'bun';

export async function recordProjectCreated(
	tx: TransactionSQL,
	tenantId: string,
	projectId: string,
	actorId: string,
): Promise<void> {
	await tx`
		INSERT INTO audit.project_events (tenant_id, project_id, actor_id)
		VALUES (${tenantId}, ${projectId}, ${actorId})
	`;
}
