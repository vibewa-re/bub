<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import { resolve } from '$app/paths';
	import AppShell from '#lib/components/AppShell.svelte';
	import OrganizationIcon from '#lib/components/OrganizationIcon.svelte';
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
			<a class="button" href={resolve('/new')}>
				<Plus /><span>New <span class="max-sm:sr-only">organization</span></span>
			</a>
		{/if}
	</div>

	{#if data.organizations.length > 0}
		<ul class="rows">
			{#each data.organizations as organization (organization.slug)}
				<li class="flex-nowrap! justify-start!">
					<OrganizationIcon
						class="size-9 text-xl"
						name={organization.name}
						src={organization.icon}
					/>
					<a class="name" href={resolve('/o/[org]', { org: organization.slug })}>
						{organization.name}
					</a>
				</li>
			{/each}
		</ul>
	{:else if data.canCreate}
		<p>You're not in an organization yet. Create one, or open an invitation link.</p>
	{:else}
		<p>You're not in an organization yet. Ask for an invitation link to join one.</p>
	{/if}
</AppShell>
