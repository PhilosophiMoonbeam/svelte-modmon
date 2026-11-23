const modulePath = '^src/modules/[^/]+/';
const privateModulePath = `${modulePath}(?!index(?:[.]server)?[.]ts$)`;
const capabilityFolder = '^src/modules/[^/]+$';
const routePath = '^src/routes/';
const generatedRouteTypes = '^[.]/[$]types$';

module.exports = {
	forbidden: [
		{
			name: 'no-private-module-imports-from-outside',
			severity: 'error',
			from: { path: '^src/', pathNot: modulePath },
			to: { path: privateModulePath },
		},
		{
			name: 'no-private-cross-module-imports',
			severity: 'error',
			from: { path: '^src/modules/([^/]+)/' },
			to: { path: privateModulePath, pathNot: '^src/modules/$1/' },
		},
		{
			name: 'modules-do-not-import-delivery-or-composition',
			severity: 'error',
			from: { path: modulePath },
			to: { path: '^src/(?:routes|server)/' },
		},
		{
			name: 'shared-code-does-not-import-app-layers',
			severity: 'error',
			from: { path: '^src/lib/' },
			to: { path: '^src/(?:modules|routes|server)/' },
		},
		{
			name: 'routes-do-not-import-server-infrastructure',
			severity: 'error',
			from: { path: routePath },
			to: { path: '^src/lib/server/' },
		},
		{
			name: 'routes-use-only-project-page-composition',
			severity: 'error',
			from: { path: routePath },
			to: {
				path: '^src/server/',
				pathNot: '^src/server/project-page[.]server[.]ts$',
			},
		},
		{
			name: 'no-source-cycles',
			severity: 'error',
			from: { path: '^src/' },
			to: { path: '^src/', circular: true },
		},
		{
			name: 'no-capability-cycles',
			severity: 'error',
			scope: 'folder',
			from: { path: capabilityFolder },
			to: { path: capabilityFolder, circular: true },
		},
		{
			name: 'no-unresolved-local-imports',
			severity: 'error',
			from: { path: '^src/' },
			// Inside routes, svelte-check/build own the generated './$types' edge: dependency-cruiser reports unresolved type-only and runtime imports alike as unknown.
			to: {
				path: '^(?:#|[.]{1,2}(?:/|$))',
				pathNot: generatedRouteTypes,
				couldNotResolve: true,
			},
		},
		{
			name: 'no-unresolved-route-types-outside-routes',
			severity: 'error',
			from: { path: '^src/', pathNot: routePath },
			to: { path: generatedRouteTypes, couldNotResolve: true },
		},
	],
	options: {
		doNotFollow: { path: '(?:^|/)(?:node_modules|[.]svelte-kit)/' },
		tsConfig: { fileName: 'tsconfig.json' },
		tsPreCompilationDeps: true,
		enhancedResolveOptions: {
			exportsFields: ['exports'],
			conditionNames: ['import', 'default'],
		},
	},
};
