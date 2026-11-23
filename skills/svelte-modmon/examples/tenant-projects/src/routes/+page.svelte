<script lang="ts">
import { enhance } from '$app/forms';
import type { PageProps } from './$types';

let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Tenant projects</title>
</svelte:head>

<main>
	<h1>Tenant projects</h1>

	{#if form?.message}
		<p id="form-message" role="alert">{form.message}</p>
	{/if}

	{#if data.signedIn}
		<form method="POST" action="?/signOut">
			<button type="submit">Sign out</button>
		</form>

		{#if data.canCreate}
			<form method="POST" action="?/create" use:enhance>
				<label for="project-title">Project title</label>
				<input id="project-title" name="title" aria-describedby={form?.message ? 'form-message' : undefined} />
				<button type="submit">Create project</button>
			</form>
		{:else}
			<p>Read-only access</p>
		{/if}

		<h2>Projects</h2>
		{#if data.projects.length}
			<ul>
				{#each data.projects as project (project.id)}
					<li>{project.title}</li>
				{/each}
			</ul>
		{:else}
			<p>No projects yet.</p>
		{/if}
	{:else}
		<form method="POST" action="?/signIn">
			<label for="session-token">Session token</label>
			<input
				id="session-token"
				name="token"
				type="password"
				autocomplete="off"
				aria-describedby={form?.message ? 'form-message' : undefined}
			/>
			<button type="submit">Sign in</button>
		</form>
	{/if}
</main>

<style>
	main {
		max-inline-size: 42rem;
		margin: 2rem auto;
		padding-inline: 1rem;
		font: 1rem/1.5 system-ui, sans-serif;
	}

	form {
		margin-block: 1rem;
	}

	label {
		display: block;
	}

	input,
	button {
		font: inherit;
	}

	[role='alert'] {
		font-weight: 600;
	}
</style>
