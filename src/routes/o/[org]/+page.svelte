<script lang="ts">
	import Globe from '@lucide/svelte/icons/globe';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';
	import { untrack } from 'svelte';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import DomainFilter from '#lib/components/DomainFilter.svelte';
	import Drawer from '#lib/components/Drawer.svelte';
	import LinkForm from '#lib/components/LinkForm.svelte';
	import LinkRow from '#lib/components/LinkRow.svelte';
	import Pagination from '#lib/components/Pagination.svelte';
	import { shortUrl } from '#lib/short-url.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let org = $derived(data.org.slug);
	let list = $derived(resolve('/o/[org]', { org }));
	let narrowed = $derived(data.search !== '' || data.hostname !== '');

	let creating = $state(false);

	let search = $state(untrack(() => data.search));
	let timer: ReturnType<typeof setTimeout> | undefined;

	// Leaving, or searching right away, makes a search that still waits pointless.
	beforeNavigate(() => clearTimeout(timer));
	// Results that arrive while someone types must not replace what they typed since.
	afterNavigate(({ type }) => {
		if (type !== 'goto') search = data.search;
	});

	/** Shows the links for a search and a domain, from the first page. */
	function show(text: string, hostname: string) {
		const query = new URLSearchParams([
			...(text.trim() ? [['q', text.trim()]] : []),
			...(hostname ? [['domain', hostname]] : [])
		]);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- `list` is resolved
		return goto(`${list}?${query.toString()}`, { replace: true, reset: false });
	}

	function searchSoon() {
		clearTimeout(timer);
		timer = setTimeout(() => void show(search, data.hostname), 250);
	}

	function clear() {
		search = '';
		void show('', data.hostname);
	}
</script>

<svelte:head>
	<title>Links · bub</title>
</svelte:head>

<div class="mb-3 flex flex-wrap items-center gap-2 sm:mb-5 sm:gap-2.5">
	<!-- Phones get two lines: the title with the main button, then the search with the filter. -->
	<h1 class="mr-auto max-sm:basis-1/2">Links</h1>
	{#if narrowed || data.paging.count > 0}
		<form
			class="relative max-sm:order-1 max-sm:grow max-sm:basis-1/2 sm:w-64"
			role="search"
			data-sveltekit-reset="false"
		>
			<Search
				class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faded"
			/>
			<input
				class="input px-9 [&::-webkit-search-cancel-button]:hidden"
				type="search"
				name="q"
				value={search}
				placeholder="Search links"
				aria-label="Search links"
				autocomplete="off"
				oninput={(event) => {
					search = event.currentTarget.value;
					searchSoon();
				}}
			/>
			{#if data.hostname}<input type="hidden" name="domain" value={data.hostname} />{/if}
			{#if search}
				<button
					class="icon absolute top-1/2 right-1.5 size-8 -translate-y-1/2 text-faded"
					type="button"
					aria-label="Clear search"
					onclick={clear}
				>
					<X class="size-4" />
				</button>
			{/if}
		</form>
		{#if data.domains.length > 1}
			<DomainFilter
				domains={data.domains}
				selected={data.hostname}
				onselect={(hostname: string) => void show(search, hostname)}
			/>
		{/if}
	{/if}
	{#if data.domains.length > 0 && data.org.canEdit}
		<!-- A link, so that it also opens in a new tab and works before the page is ready. -->
		<a
			class="button"
			href={resolve('/o/[org]/links/new', { org })}
			onclick={(event) => {
				if (event.metaKey || event.ctrlKey || event.shiftKey) return;
				event.preventDefault();
				creating = true;
			}}
		>
			<Plus /><span>New <span class="max-sm:sr-only">link</span></span>
		</a>
	{/if}
</div>

{#if data.hostname}
	<p class="mb-3">
		<button
			class="tap inline-flex max-w-full items-center gap-2 rounded-full border border-line bg-muted px-3 py-1 text-sm hover:border-field-line"
			type="button"
			aria-label="Stop filtering by {data.hostname}"
			onclick={() => void show(search, '')}
		>
			<Globe class="size-4 flex-none text-faded" />
			<span class="truncate">{data.hostname}</span>
			<X class="size-4 flex-none text-faded" />
		</button>
	</p>
{/if}

{#if data.links.length > 0}
	<ul class="overflow-hidden rounded-xl border border-line bg-field">
		{#each data.links as link (link.id)}
			<LinkRow {link} {org} canEdit={data.org.canEdit} />
		{/each}
	</ul>
	<Pagination {...data.paging} noun="link" />
{:else}
	<div
		class="grid justify-items-center gap-3 rounded-xl border border-line bg-field px-4 py-8 text-center"
	>
		{#if narrowed}
			<p class="wrap-anywhere">
				No links match{data.search ? ` “${data.search}”` : ''}{data.hostname
					? ` on ${data.hostname}`
					: ''}.
			</p>
			<a class="button quiet" href={list}>Show all links</a>
		{:else if data.domains.length > 0}
			<p>No links yet.</p>
			{#if data.org.canEdit}
				<button class="button quiet" type="button" onclick={() => (creating = true)}>
					<Plus />Create the first one
				</button>
			{/if}
		{:else if data.org.canAdmin}
			<p>Links live on a domain.</p>
			<a class="button" href={resolve('/o/[org]/domains', { org })}><Plus />Set one up</a>
		{:else}
			<p>An admin needs to set up a domain before links can be created.</p>
		{/if}
	</div>
{/if}

<Drawer title="New link" bind:open={creating}>
	<LinkForm
		action={resolve('/o/[org]/links/new', { org })}
		submit="Create link"
		domains={data.domains}
		initial={{
			destination: '',
			paths: [],
			domain: data.domains.find(({ hostname }) => hostname === data.hostname)?.id
		}}
		onsaved={async ({ hostname, path }: { hostname: string; path: string }) => {
			// The new link comes first in the whole list, but might not match a search.
			search = '';
			await goto(resolve('/o/[org]', { org }), { refreshAll: true });
			creating = false;
			toast(`${hostname}/${path} is ready`, { copy: shortUrl(page.url.origin, hostname, path) });
		}}
	/>
</Drawer>
