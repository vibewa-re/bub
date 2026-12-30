<script lang="ts">
	import ChartLine from '@lucide/svelte/icons/chart-line';
	import Folder from '@lucide/svelte/icons/folder';
	import Globe from '@lucide/svelte/icons/globe';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Link from '@lucide/svelte/icons/link';
	import Settings from '@lucide/svelte/icons/settings';
	import Tag from '@lucide/svelte/icons/tag';
	import Users from '@lucide/svelte/icons/users';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import AppShell from '#lib/components/AppShell.svelte';
	import OrganizationMenu from '#lib/components/OrganizationMenu.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	let org = $derived(data.org.slug);
	let section = $derived(page.route.id?.split('/')[3] ?? 'links');
	const current = (name: string) => (section === name ? 'page' : undefined);
</script>

<AppShell>
	{#snippet top()}
		<OrganizationMenu
			current={data.org}
			organizations={data.organizations}
			canCreate={data.canCreate}
		/>
	{/snippet}
	{#snippet nav()}
		<a class="nav-link" href={resolve('/o/[org]', { org })} aria-current={current('links')}>
			<Link />Links
		</a>
		<a
			class="nav-link"
			href={resolve('/o/[org]/folders', { org })}
			aria-current={current('folders')}
		>
			<Folder />Folders
		</a>
		<a class="nav-link" href={resolve('/o/[org]/tags', { org })} aria-current={current('tags')}>
			<Tag />Tags
		</a>
		<a
			class="nav-link"
			href={resolve('/o/[org]/analytics', { org })}
			aria-current={current('analytics')}
		>
			<ChartLine />Analytics
		</a>
		<a
			class="nav-link"
			href={resolve('/o/[org]/domains', { org })}
			aria-current={current('domains')}
		>
			<Globe />Domains
		</a>
		<h2 class="nav-heading">Organization</h2>
		{#if data.org.canAdmin}
			<a
				class="nav-link"
				href={resolve('/o/[org]/settings', { org })}
				aria-current={current('settings')}
			>
				<Settings />General
			</a>
		{/if}
		<a
			class="nav-link"
			href={resolve('/o/[org]/members', { org })}
			aria-current={current('members')}
		>
			<Users />Members
		</a>
		{#if data.org.canAdmin}
			<a
				class="nav-link"
				href={resolve('/o/[org]/api-keys', { org })}
				aria-current={current('api-keys')}
			>
				<KeyRound />API keys
			</a>
		{/if}
	{/snippet}
	{@render children()}
</AppShell>
