<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Blocks from '@lucide/svelte/icons/blocks';
	import ChartLine from '@lucide/svelte/icons/chart-line';
	import Folder from '@lucide/svelte/icons/folder';
	import Globe from '@lucide/svelte/icons/globe';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Link from '@lucide/svelte/icons/link';
	import Plug from '@lucide/svelte/icons/plug';
	import Settings from '@lucide/svelte/icons/settings';
	import Tag from '@lucide/svelte/icons/tag';
	import Users from '@lucide/svelte/icons/users';
	import Webhook from '@lucide/svelte/icons/webhook';
	import { prefersReducedMotion } from 'svelte/motion';
	import { fly } from 'svelte/transition';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import AppShell from '#lib/components/AppShell.svelte';
	import OrganizationMenu from '#lib/components/OrganizationMenu.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	let org = $derived(data.org.slug);
	// The settings have a sidebar of their own, where the pages are one level further down.
	let [section = 'links', setting = 'general'] = $derived(page.route.id?.split('/').slice(3) ?? []);
	const current = (name: string) =>
		(section === 'settings' ? setting : section) === name ? 'page' : undefined;

	// The settings come in from the right and leave to it, and the other links do so on the left.
	const slide = (x: number) => ({ x, duration: prefersReducedMotion.current ? 0 : 200 });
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
		<!-- Both sets of links share a cell while one makes way for the other. -->
		<div class="grid overflow-x-clip">
			{#if section === 'settings'}
				<div class="col-start-1 row-start-1 grid content-start gap-0.5" transition:fly={slide(24)}>
					<div class="flex items-center gap-1 pb-1">
						<a
							class="icon"
							href={resolve('/o/[org]', { org })}
							aria-label="Back to {data.org.name}"
						>
							<ArrowLeft />
						</a>
						<h2 class="text-xl leading-tight font-bold">Settings</h2>
					</div>
					<h3 class="nav-heading mt-2!">Organization</h3>
					{#if data.org.canAdmin}
						<a
							class="nav-link"
							href={resolve('/o/[org]/settings', { org })}
							aria-current={current('general')}
						>
							<Settings />General
						</a>
					{/if}
					<a
						class="nav-link"
						href={resolve('/o/[org]/settings/members', { org })}
						aria-current={current('members')}
					>
						<Users />Members
					</a>
					<h3 class="nav-heading">Integrations</h3>
					{#if data.org.canAdmin}
						<a
							class="nav-link"
							href={resolve('/o/[org]/settings/api-keys', { org })}
							aria-current={current('api-keys')}
						>
							<KeyRound />API keys
						</a>
					{/if}
					<a
						class="nav-link"
						href={resolve('/o/[org]/settings/mcp', { org })}
						aria-current={current('mcp')}
					>
						<Plug />MCP
					</a>
					{#if data.org.canAdmin}
						<a
							class="nav-link"
							href={resolve('/o/[org]/settings/oauth-apps', { org })}
							aria-current={current('oauth-apps')}
						>
							<Blocks />OAuth apps
						</a>
						<a
							class="nav-link"
							href={resolve('/o/[org]/settings/webhooks', { org })}
							aria-current={current('webhooks')}
						>
							<Webhook />Webhooks
						</a>
					{/if}
				</div>
			{:else}
				<div class="col-start-1 row-start-1 grid content-start gap-0.5" transition:fly={slide(-24)}>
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
					<a
						class="nav-link"
						href={resolve('/o/[org]/tags', { org })}
						aria-current={current('tags')}
					>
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
					<!-- Leads to a sidebar of its own. Everyone gets to see who the members are. -->
					<a
						class="nav-link mt-4"
						href={data.org.canAdmin
							? resolve('/o/[org]/settings', { org })
							: resolve('/o/[org]/settings/members', { org })}
					>
						<Settings />Settings
					</a>
				</div>
			{/if}
		</div>
	{/snippet}
	{@render children()}
</AppShell>
