const modulePath = '^src/modules/[^/]+/';
const privateModulePath = `${modulePath}(?!index(?:[.]server)?[.]ts$)`;
const capabilityFolder = '^src/modules/[^/]+$';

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
			name: 'no-unresolved-package-imports',
			severity: 'error',
			from: { path: '^src/' },
			// Kit virtual modules and generated route types do not use the package import map.
			to: { path: '^#', couldNotResolve: true },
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
