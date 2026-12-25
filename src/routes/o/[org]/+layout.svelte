<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import AppShell from '#lib/components/AppShell.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	let org = $derived(data.org.slug);
	let section = $derived(page.route.id?.split('/')[3] ?? 'links');
	const current = (name: string) => (section === name ? 'page' : undefined);
</script>

<AppShell organization={data.org.name}>
	{#snippet nav()}
		<a href={resolve('/o/[org]', { org })} aria-current={current('links')}>Links</a>
		<a href={resolve('/o/[org]/domains', { org })} aria-current={current('domains')}>Domains</a>
		<a href={resolve('/o/[org]/members', { org })} aria-current={current('members')}>Members</a>
	{/snippet}
	{@render children()}
</AppShell>
