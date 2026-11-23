import type { Actor } from '#identity/server';

declare global {
	namespace App {
		interface Locals {
			actor: Actor | null;
		}
	}
}
