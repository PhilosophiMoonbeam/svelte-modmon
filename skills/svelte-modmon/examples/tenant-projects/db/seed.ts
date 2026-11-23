import { SQL } from 'bun';
import { type Actor, issueDemoSession } from '#identity/server';

const url = Bun.env.ADMIN_DATABASE_URL;
if (!url)
	throw new Error(
		'ADMIN_DATABASE_URL is required to seed the disposable database',
	);

const admin = new SQL(url);
try {
	const editor: Actor = {
		id: crypto.randomUUID(),
		tenantId: crypto.randomUUID(),
		role: 'editor',
	};
	const viewer: Actor = {
		id: crypto.randomUUID(),
		tenantId: crypto.randomUUID(),
		role: 'viewer',
	};

	const tokens = await admin.begin(async (tx) => {
		const editorToken = await issueDemoSession(tx, editor);
		const viewerToken = await issueDemoSession(tx, viewer);
		await tx`
			INSERT INTO projects.projects (tenant_id, title)
			VALUES (${editor.tenantId}, 'Amber field notes'), (${viewer.tenantId}, 'Indigo field notes')
		`;
		return { editorToken, viewerToken };
	});
	console.log(JSON.stringify(tokens));
} finally {
	await admin.close();
}
