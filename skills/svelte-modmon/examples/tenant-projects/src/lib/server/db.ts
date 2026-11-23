import { SQL } from 'bun';
import { DATABASE_URL } from '$app/env/private';

let database: SQL | undefined;

export function getDatabase(): SQL {
	if (!DATABASE_URL)
		throw new Error('DATABASE_URL is required to access the database');
	if (!database) database = new SQL(DATABASE_URL);
	return database;
}
