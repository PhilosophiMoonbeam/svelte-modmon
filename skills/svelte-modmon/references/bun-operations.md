# Bun operations

## Scaffold and version gate

- Install the current stable Bun from [Bun installation](https://bun.com/docs/installation); pin the tested version in development, CI, and the deployment image. Use the same runtime in the build and production stages. The official Bun adapter requires Bun 1.4 or newer.
- For a new app, run `bunx --bun sv create my-app --template minimal --types ts --no-add-ons --install bun`. From the app root, commit `bun.lock` and use `bun ci` (equivalent to `bun install --frozen-lockfile`) in CI. Keep one package-manager lockfile. Install local CLIs as dev dependencies and run them through package scripts in CI.
- Bun as package manager does not imply Bun as runtime: Bun respects `#!/usr/bin/env node` by default. Use `bunx --bun <cli>` for one-off CLIs and `bun run --bun dev` / `bun run --bun build` for Vite scripts. The Bun adapter calls Bun's build API; running its build under Node fails.
- Read the resolved Kit version in the lockfile before applying this guide. Kit 3's baseline peer ranges are Vite `^8.0.12`, TypeScript `^6.0.0`, Svelte `^5.57.1`, and `@sveltejs/vite-plugin-svelte` `^7.0.0`. Check the selected Kit, Vite plugin, and adapter peers before locking upgrades. Kit's Node engine floor (22.17) is for Node, not a Bun version requirement.
- If the scaffold or existing app resolves Kit 2, upgrade to the latest 2.x, address deprecations, then run `bunx --bun sv migrate sveltekit-3` and apply the migration guide. Update and lock the toolchain together. Do not combine Kit 2 configuration and environment recipes with Kit 3.

Sources: [Svelte CLI scaffold](https://svelte.dev/docs/cli/sv-create), [Bun executable shebangs](https://bun.com/docs/pm/bunx#shebangs), [Bun install](https://bun.com/docs/pm/cli/install), [Kit 3 migration](https://svelte.dev/docs/kit/migrating-to-sveltekit-3), [Kit 3.0 package manifest](https://github.com/sveltejs/kit/blob/%40sveltejs/kit%403.0.0/packages/kit/package.json).

## Kit 3 configuration and checks

- Configure `sveltekit({...})` from `@sveltejs/kit/vite` in `vite.config.ts`. Pass `adapter`, `compilerOptions`, and other Kit options directly to the plugin; do not nest them under `kit` or retain `svelte.config.js`.
- Use native `package.json` `imports`: map `"#lib/*"` to `"./src/lib/*"`, adding `"#lib"` only if it points to an actual entry file. Use explicit module extensions and named mappings for capability facades, not a wildcard into module internals. Remove old `$lib` aliases and duplicate TypeScript path mappings.
- Extend `$app/tsconfig` in the root `tsconfig.json`, with explicit `include` and `exclude` arrays. Keep `$app/*` framework imports (e.g. `$app/state` and `$app/env`); do not replace them with package imports. Use `$app/state`, not `$app/stores`.
- Run Biome for lint and formatting, and separately run `svelte-kit sync` then `svelte-check --tsconfig ./tsconfig.json` with the locked tools. A successful Vite build or Biome run is not a Svelte/TypeScript diagnostic pass. A stale alias can resolve in an editor while failing the production build; both checks must pass.

Sources: [Kit 3 migration](https://svelte.dev/docs/kit/migrating-to-sveltekit-3), [Kit Vite plugin options](https://svelte.dev/docs/kit/@sveltejs-kit-vite), [Kit TypeScript config](https://svelte.dev/docs/kit/$app-tsconfig).

## Configuration and secrets

- Export `variables = defineEnvVars({...})` from `src/env.ts`; import `defineEnvVars` from `@sveltejs/kit/env`. Declare a schema (Standard Schema or validator function) for each consumed value. Variables are private and dynamic by default; import private values only from `$app/env/private` in server code. Use `public: true` and `$app/env/public` only for values safe to expose to every browser, including when supplied at runtime.
- Supply real build inputs during the build. Reserve `static: true` for non-secret values intentionally fixed and inlined at build time. Inject secrets at runtime through the deployment environment; do not commit `.env` values or copy them into the artifact. Bun loads `.env` files automatically, so keep development files out of the production workdir and image.
- For runtime-only inputs, use `building` from `$app/env` to allow a missing value during build analysis and prerendering, while still requiring and validating it at startup. Do not silently accept invalid supplied values or use dummy credentials. Keep affected routes out of prerendering and defer service initialization that needs those values until runtime. A route cannot require a live private dependency during prerender and also build without its configuration.
- Check that the production build works without runtime-only secrets, startup fails clearly when a required secret is missing or malformed, and valid runtime config is used without leaking values into HTML, client assets, public env, or logs. Validation errors should name the setting without including its value.

Source: [Kit environment variables](https://svelte.dev/docs/kit/environment-variables).

## Build and deploy one server

- Match the adapter to the host's execution model. On a Bun server or container, install `bun add -d @sveltejs/adapter-bun` and pass `adapter: adapter()` to `sveltekit`, importing `adapter` from `@sveltejs/adapter-bun`. Do not copy the deprecated community adapter or assume a provider's Node or edge output runs under Bun. [`adapter-node`](https://svelte.dev/docs/kit/adapter-node) explicitly targets Node upstream; running its output under Bun, even when verified, is a compatibility choice, not upstream Bun support.
- Build with `bun run --bun build`; stage the adapter output, `package.json`, and runtime dependencies from `bun install --production --frozen-lockfile` using the committed `bun.lock`. For the default Bun adapter output, start the resulting artifact with `bun ./build` in the production image and with the intended runtime config. For other adapters, smoke the actual host entry or deployed artifact. `vite preview` does not prove that the adapter entry boots or that externalized runtime dependencies are present.
- Prefer runtime `ORIGIN` for a fixed public origin when promoting one artifact between environments; use `paths.origin` in the Vite plugin if the origin is deliberately fixed at build time. On Bun and Node adapters, configured `paths.origin` takes precedence over runtime `ORIGIN`. The Bun adapter assumes HTTPS when deriving an origin unless configured otherwise. An incorrect scheme or host can make a form POST fail CSRF validation even when GETs work. Do not weaken CSRF checks to fix it.
- Only enable adapter forwarded-header settings behind a controlled proxy that overwrites the trusted headers and whose backend is not directly reachable by clients. Configure any forwarded client-IP header and proxy depth for the actual topology. Smoke through the real ingress with SSR, an asset, an intended same-origin form POST, a rejected untrusted cross-origin POST, and a request that exercises a private dependency.

Source: [Official Kit Bun adapter](https://svelte.dev/docs/kit/adapter-bun), including its [origin selection](https://github.com/sveltejs/kit/blob/main/packages/adapter-bun/src/handler.js).

## Release, drain, and observe

- Run schema migrations once as a release job before sending traffic to the new revision, with a separate role restricted to needed schema changes. Give the application role only its required data privileges. Do not run migrations in every replica at boot. For rolling releases, keep the migration compatible with both active revisions; defer destructive changes until the old revision is retired.
- Gate readiness on valid startup config and critical dependency availability using bounded checks. Keep liveness separate so a database outage does not restart every replica. Remove an instance from readiness and traffic before terminating it. Budget time for in-flight requests and pool/job cleanup before the host kill deadline. With the Bun adapter, check `SIGTERM` handling, `SHUTDOWN_TIMEOUT`, and `sveltekit:shutdown` cleanup under production conditions; verify an in-flight request can finish and new requests go elsewhere.
- Start with structured request logs, latency/error metrics, and a correlation ID. Use bounded metric labels such as route ID, method, and status class; never use raw URLs, request IDs, user IDs, or tenant IDs as labels. Exclude credentials, cookies, bodies, and PII from logs and traces by default. Test a representative failure to confirm useful diagnostics without sensitive data.
- Add tracing only when needed. In Kit 3, `src/instrumentation.server.ts` loads before app code if the adapter supports it; set `tracing.server: true` in the Vite plugin to emit Kit spans. Check the adapter, Bun version, OpenTelemetry SDK, exporter, and selected instrumentations together in the actual artifact. Confirm spans arrive without delaying startup or shutdown; do not copy Node loader flags or auto-instrumentation assumptions into Bun.

Sources: [Kit observability](https://svelte.dev/docs/kit/observability), [Bun adapter graceful shutdown](https://svelte.dev/docs/kit/adapter-bun#Graceful-shutdown).

## Long-lived browser tabs

- Use reactive `updated.current` from `$app/state` to offer a safe reload when a new release is detected; do not force reload while edits are unsaved. Kit 3 polls hourly by default; `updated.check()` requests an immediate check. Check an open tab across a rollout and retain old immutable assets long enough for that rollout.
- Omit a service worker unless offline behavior or deliberate precaching warrants it. Kit 3 bundles and registers it as an ES module. If adopted, put `src/service-worker/index.ts` in its own TypeScript project extending `$app/tsconfig/service-worker` and exclude it from the root project. Use `$app/manifest` for build assets and `$app/env` for the version; do not use the removed `$service-worker` module. Scope caches by release, avoid caching authenticated HTML and private responses, and test update and sign-out with an old tab open.

Sources: [`updated` state](https://svelte.dev/docs/kit/$app-state#updated), [Kit service workers](https://svelte.dev/docs/kit/service-workers), [application manifest](https://svelte.dev/docs/kit/$app-manifest).
