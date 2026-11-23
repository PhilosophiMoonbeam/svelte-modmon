import { defineConfig } from '@playwright/test';

const port = process.env.APP_PORT ?? '4173';
const baseURL = `http://localhost:${port}`;

export default defineConfig({
	testDir: './tests',
	workers: 1,
	use: {
		baseURL,
		browserName: 'chromium',
		channel: process.env.MODMON_BROWSER_CHANNEL || undefined,
		screenshot: 'off',
		trace: 'off',
		video: 'off',
	},
	projects: [
		{ name: 'native', use: { javaScriptEnabled: false } },
		{ name: 'enhanced', use: { javaScriptEnabled: true } },
	],
	webServer: {
		// Playwright merges webServer.env with the runner's environment.
		command:
			'env -u ADMIN_DATABASE_URL -u MODMON_EDITOR_TOKEN -u MODMON_VIEWER_TOKEN bun run start',
		env: {
			BUN_OPTIONS: '--no-env-file',
			HOST: '127.0.0.1',
			PORT: port,
			ORIGIN: baseURL,
		},
		url: baseURL,
		reuseExistingServer: false,
	},
});
