<script lang="ts">
	import { resolve } from '$app/paths';
	import AppShell from '#lib/components/AppShell.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Organizations · bub</title>
</svelte:head>

<AppShell>
	<div class="title">
		<h1>Organizations</h1>
		{#if data.canCreate}
			<a class="button" href={resolve('/new')}>New organization</a>
		{/if}
	</div>

	{#if data.organizations.length > 0}
		<ul class="rows">
			{#each data.organizations as organization (organization.slug)}
				<li>
					<a href={resolve('/o/[org]', { org: organization.slug })}>{organization.name}</a>
				</li>
			{/each}
		</ul>
	{:else if data.canCreate}
		<p>You're not in an organization yet. Create one, or open an invitation link.</p>
	{:else}
		<p>You're not in an organization yet. Ask for an invitation link to join one.</p>
	{/if}
</AppShell>

<style>
	li a {
		font-size: 1.2rem;
		font-weight: 600;
		color: var(--accent);
		overflow-wrap: anywhere;
	}
</style>
