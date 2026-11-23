import type { Handle } from '@sveltejs/kit/hooks';
import { readSession, SESSION_COOKIE } from '#identity/server';
import { getDatabase } from '#lib/server/db.ts';

export const handle: Handle = async ({ event, resolve }) => {
	const token = event.cookies.get(SESSION_COOKIE);
	event.locals.actor =
		token === undefined ? null : await readSession(getDatabase(), token);
	return resolve(event);
};
