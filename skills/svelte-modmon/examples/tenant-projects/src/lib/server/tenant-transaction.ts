import type { SQL, TransactionSQL } from 'bun';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function withTenant<T>(
	db: SQL,
	tenantId: string,
	use: (tx: TransactionSQL) => Promise<T>,
): Promise<T> {
	if (tenantId.length !== 36 || !uuid.test(tenantId))
		throw new Error('Invalid tenant UUID');

	const { value } = await db.begin(async (tx) => {
		await tx`select set_config('app.tenant_id', ${tenantId}::text, true)`;
		// Bun can treat a top-level array as a batch of queries. Preserve T as-is.
		return { value: await use(tx) };
	});
	return value;
}
