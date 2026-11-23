export interface ProjectSummary {
	id: string;
	title: string;
}

export function parseProjectTitle(input: unknown): string | null {
	if (typeof input !== 'string') return null;

	const title = input.trim();
	return title.length >= 1 && title.length <= 80 ? title : null;
}
