# UI state and Svelte primitives

Default to server `load` for authoritative reads, native forms and Kit form actions for writes, and local component state for transient interactions. Add another state owner only when the value needs a different lifetime.

## Choose the owner

| Value | Owner and lifetime |
| --- | --- |
| Saved records, permissions, business decisions | The server owns them. Return only fields the UI may see from server `load`; render that data rather than copying it into a client store. Validate and authorize writes on the server. Reconcile against fresh server data after a mutation. |
| Shareable search, filters, sort, pagination | The URL query string. Read and validate it in `load` if it affects results. Use a GET form, links, or normal `goto` so loading, reload, and back/forward agree. Do not put secrets in URLs. |
| A dialog that Back should dismiss | A browser history entry: `goto('', { shallow: true, state: { showDetails: true } })`. Type it with `App.PageState` and read `page.state` from `$app/state`. Shallow routing does not rerun `load`; don't use it for search or sort that changes server results. Treat this state as client-only and transient by default, not as SSR input. Keep a real link if there is a standalone detail page. |
| A small, non-sensitive draft worth restoring on Back | Use Kit's `snapshot` helper from `$app/navigation` during component initialization. Capture the minimum serializable draft and restore it into local state. Use a distinct ID if instances would otherwise collide. Snapshots persist to `sessionStorage`; never capture credentials or sensitive fields, and do not use snapshots as durable storage. |
| Open panels, focused rows, edits in progress | Keep state in the component that owns it. Pass props down and report user intent through callbacks. Use context only when several descendants genuinely need the same state. |

See Kit [state management](https://svelte.dev/docs/kit/state-management), [app state](https://svelte.dev/docs/kit/$app-state), [shallow routing](https://svelte.dev/docs/kit/shallow-routing), and [snapshots](https://svelte.dev/docs/kit/snapshots).

## Scope state to the render tree

Create the typed `createContext<T>()` getter/setter pair in a module; it defines the context, not the value. In the provider's component initialization, install the value for that render tree. Pass a getter that reads the current reactive prop or derived value, or create a reactive state instance per provider and share that instance. Descendants must read the getter or reactive field within markup or a derivation, not cache its initial value. If the provider can replace the instance, expose it through a getter as well.

Keep request data in request-local variables or `event.locals`, and return data from `load` rather than writing it into shared state. A module-level mutable store or rune instance can outlive SSR requests: one tenant's render could pick up another tenant's data while their requests overlap. Component context isolates the render tree; it does not authorize server access. See [Svelte context](https://svelte.dev/docs/svelte/context).

## Use the smallest reactive primitive

- **Inputs and calculations.** Type component inputs with [`$props`](https://svelte.dev/docs/svelte/$props). Props can change without a remount. Use [`$derived`](https://svelte.dev/docs/svelte/$derived) for calculations from current inputs, not `const label = data.label` or `$state(data.label)` when the value must track updates. A draft may intentionally start from a prop; decide explicitly when it resets, for example when the record ID changes, without overwriting unsaved edits on every refresh.
- **Locally owned state.** Use [`$state`](https://svelte.dev/docs/svelte/$state) for mutable reactive values, ordinary variables for non-reactive values, and `$state.raw` for replace-only objects or arrays. Assign a new value; in-place changes such as `push` are not tracked by a raw container.
- **External synchronization.** Use [`$effect`](https://svelte.dev/docs/svelte/$effect) to synchronize with an external system, not to mirror props or calculate state. Effects run in the browser, not during SSR. Return cleanup for subscriptions, timers, or other resources; it runs before reruns and on destruction. Handle user-initiated work in its event handler. For element-bound integration, prefer [`{@attach ...}`](https://svelte.dev/docs/svelte/@attach): the attachment sets up when the element mounts (and reruns when its reactive dependencies change), and its returned teardown runs before reruns and when the element is removed.
- **Rendering identity.** Use a [keyed each block](https://svelte.dev/docs/svelte/each) with a stable, unique record ID, not the array index. Otherwise, sorting editable rows can leave an input's local state attached to the wrong record. Use a [`{#key}` block](https://svelte.dev/docs/svelte/key) only when you intend to destroy and recreate a subtree, not to fix stale derived values.
- **Reusable rendering.** For generic list or table components, declare the item type in `<script lang="ts" generics="T">` and use it consistently in the props (for example `items: readonly T[]`, `row: Snippet<[T]>`, and `onselect?: (item: T) => void`). Use [`{@render row(item)}`](https://svelte.dev/docs/svelte/@render) for markup customization and a [callback prop](https://svelte.dev/docs/svelte/v5-migration-guide#Event-changes-Component-events) for intent; the state owner handles the mutation. See [snippets](https://svelte.dev/docs/svelte/snippet) and [generic props](https://svelte.dev/docs/svelte/typescript#Generic-$props).

## Preserve native form behavior

Use a real `<form method="POST">` with labeled, named controls, a submit button, and server validation. Associate field errors with their inputs and make the result perceivable and keyboard-accessible. The no-JavaScript path must work. Kit's [`use:enhance`](https://svelte.dev/docs/kit/form-actions#Progressive-enhancement-use:enhance) is the deliberate exception to preferring attachments over actions: it is Kit's supported enhancement for POST forms targeting `+page.server` actions, not GET forms or `+server` endpoints. Do not replace native submission with a click handler. If you customize enhancement, preserve validation feedback, focus, and the redirect or refresh behavior the user depends on.

## Opt in to Async Svelte only for a concrete need

Keep stable server loading first. If adopting [Async Svelte](https://svelte.dev/docs/svelte/await-expressions), explicitly enable `compilerOptions.experimental.async` and document the reason. Start independent reads together (for example with `Promise.all` in script); sequential script awaits create a waterfall. Place [boundaries](https://svelte.dev/docs/svelte/svelte-boundary) around independently fallible UI, with a `pending` snippet for the initial wait and a `failed` snippet for render failures. The pending snippet does not reappear for subsequent updates; add a separate update indicator only if needed.

Prefer framework-managed hydration. If using low-level [`hydratable`](https://svelte.dev/docs/svelte/hydratable), treat the serialized result as browser-visible response content: include only authorized, necessary fields, no credentials or server-only metadata. Use stable, namespaced, application-controlled keys; never interpolate untrusted input into a key. Preserve the site's CSP.

Prefer Kit preloading for route navigation. Use [`fork`](https://svelte.dev/docs/svelte/svelte#fork) only for an explicit speculative-rendering need that ordinary loading does not meet. Commit when the user confirms the transition; discard when they cancel, leave, or supersede it. Speculative state is not applied unless committed; discarding cannot undo external side effects, so do not put writes in a fork.

## Review check

Run overlapping SSR requests for different tenants and confirm each HTML and hydration payload contains only its own data. Change parent props without remounting and reorder editable rows; confirm labels and drafts follow the intended record. Check reload and Back/Forward for URL filters, shallow dialogs, and non-sensitive drafts. Submit once with JavaScript disabled and once with enhancement; both paths must expose errors and reflect server results. If async is enabled, simulate slow and failed reads and confirm independent regions and abandoned speculation behave as intended.
