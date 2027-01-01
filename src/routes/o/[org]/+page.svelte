<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Folder from '@lucide/svelte/icons/folder';
	import Globe from '@lucide/svelte/icons/globe';
	import Plus from '@lucide/svelte/icons/plus';
	import UserRound from '@lucide/svelte/icons/user-round';
	import Search from '@lucide/svelte/icons/search';
	import Tag from '@lucide/svelte/icons/tag';
	import X from '@lucide/svelte/icons/x';
	import { untrack, type Snippet } from 'svelte';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import LinkFilter, { type Filter } from '#lib/components/LinkFilter.svelte';
	import Drawer from '#lib/components/Drawer.svelte';
	import LinkForm from '#lib/components/LinkForm.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import LinkRow from '#lib/components/LinkRow.svelte';
	import Pagination from '#lib/components/Pagination.svelte';
	import SelectionBar from '#lib/components/SelectionBar.svelte';
	import { NO_FOLDER, NO_FOLDER_NAME } from '#lib/labels.ts';
	import type { SelectableLink } from '#lib/link-options.ts';
	import { shortUrl } from '#lib/short-url.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let org = $derived(data.org.slug);
	let list = $derived(resolve('/o/[org]', { org }));

	type Filters = Record<'folder' | 'tag' | 'domain' | 'creator', string>;
	/** The filters that were just chosen, while their links still load. */
	let upcoming = $state.raw<Filters | null>(null);
	/** What to filter by. Changes right away, so that quick choices add up. */
	let filterBy = $derived<Filters>(
		upcoming ?? {
			folder: data.folder,
			tag: data.tagIds.join(','),
			domain: data.hostname,
			creator: data.creator
		}
	);
	let filtered = $derived(Object.values(filterBy).some(Boolean));
	/** Whether the links that are shown were searched or filtered. */
	let narrowed = $derived(
		[data.search, data.folder, data.hostname, data.creator, ...data.tagIds].some(Boolean)
	);

	let creator = $derived(data.creators.find(({ id }) => id === filterBy.creator));
	let folderName = $derived(
		filterBy.folder === NO_FOLDER
			? NO_FOLDER_NAME
			: (data.folders.find(({ id }) => id === filterBy.folder)?.name ?? 'Unknown folder')
	);
	let tagIds = $derived(filterBy.tag.split(',').filter(Boolean));
	let tags = $derived(
		tagIds.map(
			(wanted) =>
				data.tags.find(({ id }) => id === wanted) ?? {
					id: wanted,
					name: 'Unknown tag',
					color: 'gray'
				}
		)
	);

	let filters = $derived(
		(
			[
				{
					key: 'folder',
					label: 'Folder',
					icon: Folder,
					placeholder: 'Search folders',
					selected: filterBy.folder,
					options:
						data.folders.length > 0
							? [
									{ value: NO_FOLDER, label: NO_FOLDER_NAME },
									...data.folders.map(({ id, name }) => ({ value: id, label: name }))
								]
							: []
				},
				{
					key: 'tag',
					label: 'Tags',
					icon: Tag,
					placeholder: 'Search tags',
					selected: filterBy.tag,
					options: data.tags.map(({ id, name, color }) => ({
						value: id,
						label: name,
						color: `var(--color-tag-${color})`
					})),
					multiple: true
				},
				{
					key: 'domain',
					label: 'Domain',
					icon: Globe,
					placeholder: 'Search domains',
					selected: filterBy.domain,
					options: data.domains.map(({ hostname }) => ({ value: hostname, label: hostname }))
				},
				{
					key: 'creator',
					label: 'Creator',
					icon: UserRound,
					placeholder: 'Search creators',
					selected: filterBy.creator,
					options: data.creators.map(({ id, name, avatar }) => ({
						value: id,
						label: name,
						avatar
					})),
					people: true
				}
			] satisfies Filter[]
		)
			// With a single option, there is nothing to tell apart, except that not all links have a tag.
			.filter(({ key, options, selected }) => options.length > (key === 'tag' ? 0 : 1) || selected)
	);

	let creating = $state(false);

	let search = $state(untrack(() => data.search));
	let timer: ReturnType<typeof setTimeout> | undefined;

	// Leaving, or searching right away, makes a search that still waits pointless.
	beforeNavigate(() => clearTimeout(timer));
	// Results that arrive while someone types must not replace what they typed since.
	afterNavigate(({ type, from, to }) => {
		if (type !== 'goto') search = data.search;
		upcoming = null;
		// It lasts through pages, searches and filters, but not in another organization.
		if (from?.params?.org !== to?.params?.org) clearSelection();
	});

	/** The selected links as they were then, because other pages don't have them. */
	let picked = $state.raw<SelectableLink[]>([]);
	/** The same links, up to date where this page shows them. */
	let selected = $derived.by<SelectableLink[]>(() => {
		const shown = new Map(data.links.map((link) => [link.id, link]));
		return picked.map((link) => shown.get(link.id) ?? link);
	});
	let selectedIds = $derived(new Set(picked.map(({ id }) => id)));
	/** The search and filters whose links are all selected, on every page. */
	let complete = $state<string | null>(null);
	let query = $derived.by(() => {
		const kept = [...page.url.searchParams].filter(
			([name]) => name !== 'page' && !name.startsWith('/')
		);
		return new URLSearchParams(kept).toString();
	});
	/** How many links are through while an action runs. */
	let progress = $state<number | null>(null);
	/** Where a range starts that is selected by holding Shift. */
	let anchor: string | null = null;

	function clearSelection() {
		picked = [];
		complete = null;
		anchor = null;
	}

	function add(links: SelectableLink[]) {
		picked = [...picked, ...links.filter(({ id }) => !selectedIds.has(id))];
	}

	function remove(ids: Set<string>) {
		picked = picked.filter(({ id }) => !ids.has(id));
		complete = null;
	}

	/** Selects the links on all pages, which only the server knows. */
	async function selectMatching() {
		const [slug, wanted] = [org, query];
		try {
			const response = await fetch(
				`${resolve('/o/[org]/links/matching', { org: slug })}?${wanted}`
			);
			if (!response.ok) throw new Error(response.statusText);
			const links = (await response.json()) as SelectableLink[];
			// Meanwhile, someone may have ended the selection or gone to another organization.
			if (org !== slug || picked.length === 0) return;
			add(links);
			complete = wanted;
		} catch {
			toast("The links couldn't be selected. Try again.", { tone: 'error' });
		}
	}

	/** Selects a link or takes it out again, together with all from the last one for a range. */
	function toggle(id: string, range: boolean) {
		const ids = data.links.map((link) => link.id);
		const from = range && anchor !== null ? ids.indexOf(anchor) : -1;
		const to = ids.indexOf(id);
		const start = from < 0 ? to : Math.min(from, to);
		const toggled = data.links.slice(start, Math.max(from, to) + 1);
		if (selectedIds.has(id)) {
			remove(new Set(toggled.map(({ id }) => id)));
		} else {
			add(toggled);
		}
		anchor = id;
	}

	/** Escape ends the selection, unless it is meant for a dialog, a menu or the search. */
	function onkeydown({ key, target }: KeyboardEvent) {
		if (key !== 'Escape' || progress !== null || !(target instanceof Element)) return;
		if (target === document.body || target.closest('.rows, .selection-bar')) clearSelection();
	}

	/** Shows the links for a search and the filters, with some of these changed, from the first page. */
	function show(changes: Partial<Filters> = {}) {
		upcoming = { ...filterBy, ...changes };
		const query = new URLSearchParams(
			Object.entries({ q: search, ...upcoming })
				.map(([name, value]) => [name, value.trim()])
				.filter(([, value]) => value)
		);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- `list` is resolved
		return goto(`${list}?${query.toString()}`, { replace: true, reset: false });
	}

	function searchSoon() {
		clearTimeout(timer);
		timer = setTimeout(() => void show(), 250);
	}

	function clear() {
		search = '';
		void show();
	}
</script>

<svelte:window {onkeydown} />

<svelte:head>
	<title>Links · bub</title>
</svelte:head>

<div class="title">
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
			{#each Object.entries(filterBy) as [name, value] (name)}
				{#if value}<input type="hidden" {name} {value} />{/if}
			{/each}
			{#if search}
				<button
					class="icon quiet small absolute top-1/2 right-1 -translate-y-1/2"
					type="button"
					aria-label="Clear search"
					onclick={clear}
				>
					<X />
				</button>
			{/if}
		</form>
		{#if filters.length > 0}
			<LinkFilter
				{filters}
				onselect={(key: string, value: string) => void show({ [key]: value })}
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

{#snippet chip(label: string, icon: Snippet, clear: () => void)}
	<button class="pill" type="button" aria-label="Stop filtering by {label}" onclick={clear}>
		{@render icon()}
		<span class="truncate">{label}</span>
		<X />
	</button>
{/snippet}

{#if filtered}
	<div class="mb-3 flex flex-wrap gap-2">
		{#if filterBy.folder}
			{#snippet icon()}<Folder class="size-4 flex-none text-faded" />{/snippet}
			{@render chip(folderName, icon, () => void show({ folder: '' }))}
		{/if}
		{#each tags as tag (tag.id)}
			{#snippet icon()}
				<span
					class="size-2.5 flex-none rounded-full"
					style:background="var(--color-tag-{tag.color})"
				></span>
			{/snippet}
			{@render chip(
				tag.name,
				icon,
				() => void show({ tag: tagIds.filter((id) => id !== tag.id).join(',') })
			)}
		{/each}
		{#if filterBy.domain}
			{#snippet icon()}<Globe class="size-4 flex-none text-faded" />{/snippet}
			{@render chip(filterBy.domain, icon, () => void show({ domain: '' }))}
		{/if}
		{#if filterBy.creator}
			{#snippet icon()}
				<UserAvatar
					class="size-4 text-[0.6rem]"
					name={creator?.name ?? '?'}
					src={creator?.avatar}
				/>
			{/snippet}
			{@render chip(creator?.name ?? 'Unknown creator', icon, () => void show({ creator: '' }))}
		{/if}
	</div>
{/if}

{#if data.links.length > 0}
	<ul class="rows">
		{#each data.links as link (link.id)}
			<LinkRow
				{link}
				{org}
				icon={data.org.icon}
				domains={data.domains}
				folders={data.folders}
				tags={data.tags}
				canEdit={data.org.canEdit}
				selected={selectedIds.has(link.id)}
				selecting={selected.length > 0}
				onselect={(range: boolean) => toggle(link.id, range)}
			/>
		{/each}
	</ul>
	<Pagination {...data.paging} noun="link" />
{:else}
	<div class="empty-state">
		{#if narrowed}
			<p class="wrap-anywhere">
				No links match{data.search ? ` “${data.search}”` : ''}{filterBy.folder
					? ` in ${folderName}`
					: ''}{tags.length > 0
					? ` tagged ${tags.map(({ name }) => name).join(' and ')}`
					: ''}{filterBy.domain ? ` on ${filterBy.domain}` : ''}{filterBy.creator
					? ` by ${creator?.name ?? 'this creator'}`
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
			<p>You need a domain in order to create links</p>
			<a class="button" href={resolve('/o/[org]/domains', { org })}>Go to Domains<ArrowRight /></a>
		{:else}
			<p>An admin needs to set up a domain before links can be created.</p>
		{/if}
	</div>
{/if}

{#if selected.length > 0}
	<SelectionBar
		links={selected}
		{org}
		folders={data.folders}
		tags={data.tags}
		elsewhere={selected.length - data.links.filter(({ id }) => selectedIds.has(id)).length}
		all={data.links.every(({ id }) => selectedIds.has(id))}
		paged={data.paging.pages > 1}
		matching={data.paging.pages > 1 && complete !== query ? data.paging.count : null}
		bind:progress
		onselectpage={() => add(data.links)}
		onselectmatching={selectMatching}
		onchanged={(ids: string[]) => remove(new Set(ids))}
		onclear={clearSelection}
	/>
{/if}

<Drawer title="New link" bind:open={creating}>
	<LinkForm
		action={resolve('/o/[org]/links/new', { org })}
		submit="Create link"
		domains={data.domains}
		folders={data.folders}
		tags={data.tags}
		initial={{
			destination: '',
			paths: [],
			folderId: data.folders.some(({ id }) => id === data.folder) ? data.folder : null,
			tagIds: data.tagIds,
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
