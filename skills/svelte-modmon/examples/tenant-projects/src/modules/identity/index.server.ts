import type { SQL, TransactionSQL } from 'bun';

export interface Actor {
	id: string;
	tenantId: string;
	role: 'editor' | 'viewer';
}

export const SESSION_COOKIE = 'modmon_session';
export const SESSION_SECONDS = 3600;

function hashToken(token: string): string {
	return new Bun.CryptoHasher('sha256').update(token).digest('hex');
}

export async function readSession(
	db: SQL,
	token: string | undefined,
): Promise<Actor | null> {
	if (token === undefined || !/^[0-9a-f]{64}$/.test(token)) return null;

	const [row] = await db<Actor[]>`
		SELECT user_id AS id, tenant_id AS "tenantId", role
		FROM identity.sessions
		WHERE token_hash = ${hashToken(token)} AND expires_at > now()
	`;
	return row ? { id: row.id, tenantId: row.tenantId, role: row.role } : null;
}

export async function issueDemoSession(
	tx: TransactionSQL,
	actor: Actor,
): Promise<string> {
	const token = crypto.getRandomValues(new Uint8Array(32)).toHex();
	await tx`
		INSERT INTO identity.sessions (token_hash, user_id, tenant_id, role, expires_at)
		VALUES (
			${hashToken(token)}, ${actor.id}, ${actor.tenantId}, ${actor.role},
			now() + ${SESSION_SECONDS}::integer * interval '1 second'
		)
	`;
	return token;
}
