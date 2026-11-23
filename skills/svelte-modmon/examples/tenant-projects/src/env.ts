import { defineEnvVars } from '@sveltejs/kit/env';
import { building } from '$app/env';

export const variables = defineEnvVars({
	DATABASE_URL: {
		schema: (value) => {
			if (building && value === undefined) return undefined;
			if (value && /^postgres(?:ql)?:\/\//.test(value)) {
				const url = URL.parse(value);
				if (url?.hostname && url.pathname.length > 1) return value;
			}
			throw new Error(
				'Expected a PostgreSQL URL with a host and database name',
			);
		},
	},
});
