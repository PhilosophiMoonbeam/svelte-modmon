import { type Actor, readSession } from '#identity/server';
import { getDatabase } from '#lib/server/db.ts';
import type { ProjectSummary } from '#projects';
import { createProject, listProjects } from './project-workflow.ts';

export function readDemoSession(token: string): Promise<Actor | null> {
	return readSession(getDatabase(), token);
}

export function listActorProjects(actor: Actor): Promise<ProjectSummary[]> {
	return listProjects(getDatabase(), actor);
}

export function createActorProject(actor: Actor, title: unknown) {
	return createProject(getDatabase(), actor, title);
}
