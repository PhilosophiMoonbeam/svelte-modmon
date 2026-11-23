import { fail, redirect } from '@sveltejs/kit';
import { readSession, SESSION_COOKIE, SESSION_SECONDS } from '#identity/server';
import { getDatabase } from '#lib/server/db.ts';
import { createProject, listProjects } from '#workflow/projects';
import type { Actions, PageServerLoad } from './$types';

export const load = (async ({ locals, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });

	const { actor } = locals;
	if (!actor) {
		return { signedIn: false, canCreate: false, projects: [] };
	}

	return {
		signedIn: true,
		canCreate: actor.role === 'editor',
		projects: await listProjects(getDatabase(), actor),
	};
}) satisfies PageServerLoad;

export const actions = {
	signIn: async ({ cookies, request }) => {
		const token = (await request.formData()).get('token');
		if (
			typeof token !== 'string' ||
			!(await readSession(getDatabase(), token))
		) {
			return fail(400, { message: 'Enter a valid, unexpired session token.' });
		}

		cookies.set(SESSION_COOKIE, token, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			maxAge: SESSION_SECONDS,
		});
		redirect(303, '/');
	},

	signOut: ({ cookies }) => {
		cookies.delete(SESSION_COOKIE, { path: '/' });
		redirect(303, '/');
	},

	create: async ({ locals, request }) => {
		const { actor } = locals;
		if (!actor) {
			return fail(401, { message: 'Sign in to create a project.' });
		}

		const title = (await request.formData()).get('title');
		const result = await createProject(getDatabase(), actor, title);
		switch (result.kind) {
			case 'forbidden':
				return fail(403, { message: 'Only editors can create projects.' });
			case 'invalid-title':
				return fail(400, {
					message: 'Enter a project title of 1–80 characters.',
				});
			case 'created':
				redirect(303, '/');
		}
	},
} satisfies Actions;
