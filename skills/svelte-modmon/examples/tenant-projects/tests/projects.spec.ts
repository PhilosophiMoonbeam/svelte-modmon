import {
	type APIRequestContext,
	type APIResponse,
	expect,
	type Page,
	type Response,
	test,
} from '@playwright/test';

const amber = 'Amber field notes';
const indigo = 'Indigo field notes';
const createAction = '/?/create';

function requiredEnv(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`${name} must be set for the browser proof`);
	return value;
}

async function expectDocument(
	response: Response | APIResponse | null,
	status: number,
	present: string[],
	absent: string[],
) {
	if (!response) throw new Error('Expected an SSR document response');
	expect(response.status()).toBe(status);
	expect(response.headers()['cache-control']).toBe('private, no-store');
	const html = await response.text();
	for (const text of present) {
		expect(html.includes(text), `SSR includes ${text}`).toBe(true);
	}
	// Never print the response body or credential values, even on failure.
	expect(
		absent.some((text) => html.includes(text)),
		'SSR excludes other-tenant data, denied titles, and credentials',
	).toBe(false);
}

async function submit(
	page: Page,
	baseURL: string,
	action: string,
	button: string,
) {
	const [response] = await Promise.all([
		page.waitForResponse(
			(response) =>
				response.url() === `${baseURL}${action}` &&
				response.request().method() === 'POST',
		),
		page.getByRole('button', { name: button, exact: true }).click(),
	]);
	return response;
}

async function signIn(page: Page, baseURL: string, token: string) {
	await page.getByLabel('Session token', { exact: true }).fill(token);
	const response = await submit(page, baseURL, '/?/signIn', 'Sign in');
	expect(response.status()).toBe(303);
	await expect(
		page.getByRole('button', { name: 'Sign out', exact: true }),
	).toBeVisible();
}

async function postCreate(
	request: APIRequestContext,
	baseURL: string,
	title: string,
) {
	try {
		return await request.post(createAction, {
			headers: { accept: 'text/html', origin: baseURL },
			form: { title },
			maxRedirects: 0,
		});
	} catch {
		// API request errors can include session cookie headers in their call log.
		throw new Error('Could not send the direct create request');
	}
}

test('persists editor creates while isolating tenant and viewer access', async ({
	baseURL,
	browser,
	javaScriptEnabled,
	page: editor,
	request: anonymous,
}) => {
	if (!baseURL) throw new Error('The browser proof requires a baseURL');
	const editorToken = requiredEnv('MODMON_EDITOR_TOKEN');
	const viewerToken = requiredEnv('MODMON_VIEWER_TOKEN');
	const secrets = [editorToken, viewerToken, requiredEnv('DATABASE_URL')];
	const run = crypto.randomUUID();
	const title = `Browser project ${run}`;
	const anonymousTitle = `Denied anonymous ${run}`;
	const viewerTitle = `Denied viewer ${run}`;
	const denied = [anonymousTitle, viewerTitle];

	const viewerContext = await browser.newContext({
		baseURL,
		javaScriptEnabled,
	});
	try {
		const viewer = await viewerContext.newPage();
		const [signedOut] = await Promise.all([editor.goto('/'), viewer.goto('/')]);
		await expectDocument(
			signedOut,
			200,
			['Sign in'],
			[amber, indigo, ...secrets],
		);
		await Promise.all([
			signIn(editor, baseURL, editorToken),
			signIn(viewer, baseURL, viewerToken),
		]);

		const [anonymousDenied, viewerDenied] = await Promise.all([
			postCreate(anonymous, baseURL, anonymousTitle),
			postCreate(viewerContext.request, baseURL, viewerTitle),
		]);
		await expectDocument(
			anonymousDenied,
			401,
			['Sign in to create a project.'],
			[amber, indigo, ...denied, ...secrets],
		);
		await expectDocument(
			viewerDenied,
			403,
			['Only editors can create projects.', indigo],
			[amber, ...denied, ...secrets],
		);

		if (javaScriptEnabled) {
			// The SSR form is visible before its enhancement is registered.
			await expect(editor.locator('form[data-enhanced]')).toBeVisible();
		}
		const input = editor.getByLabel('Project title', { exact: true });
		await input.fill('   ');
		const invalid = await submit(
			editor,
			baseURL,
			createAction,
			'Create project',
		);
		expect(invalid.request().isNavigationRequest()).toBe(!javaScriptEnabled);
		expect(invalid.status()).toBe(400);
		await expect(editor.getByRole('alert')).toHaveText(
			'Enter a project title of 1–80 characters.',
		);

		await input.fill(title);
		const created = await submit(
			editor,
			baseURL,
			createAction,
			'Create project',
		);
		expect(created.request().isNavigationRequest()).toBe(!javaScriptEnabled);
		expect(created.status()).toBe(javaScriptEnabled ? 200 : 303);
		await expect(editor.getByText(title, { exact: true })).toBeVisible();

		const [editorDocument, viewerDocument] = await Promise.all([
			editor.reload(),
			viewer.reload(),
		]);
		await expectDocument(
			editorDocument,
			200,
			[amber, title],
			[indigo, ...denied, ...secrets],
		);
		await expectDocument(
			viewerDocument,
			200,
			[indigo, 'Read-only access'],
			[amber, title, ...denied, ...secrets],
		);
		await expect(editor.getByText(amber, { exact: true })).toBeVisible();
		await expect(editor.getByText(title, { exact: true })).toBeVisible();
		await expect(editor.getByText(indigo, { exact: true })).toHaveCount(0);
		await expect(viewer.getByText(indigo, { exact: true })).toBeVisible();
		await expect(viewer.getByText(amber, { exact: true })).toHaveCount(0);
		await expect(viewer.getByText(title, { exact: true })).toHaveCount(0);
		await expect(
			viewer.getByLabel('Project title', { exact: true }),
		).toHaveCount(0);
		await expect(
			viewer.getByRole('button', { name: 'Create project', exact: true }),
		).toHaveCount(0);
	} finally {
		await viewerContext.close();
	}
});
