<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import MousePointerClick from '@lucide/svelte/icons/mouse-pointer-click';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import Split from '@lucide/svelte/icons/split';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Badge from '#lib/components/Badge.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import { shortUrl } from '#lib/short-url.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let org = $derived(data.org.slug);
	let query = $derived(data.search ? `q=${encodeURIComponent(data.search)}&` : '');
</script>

<svelte:head>
	<title>Links · bub</title>
</svelte:head>

<div class="title">
	<h1>Links</h1>
	{#if data.hasDomain && data.org.canEdit}
		<a class="button" href={resolve('/o/[org]/links/new', { org })}><Plus />New link</a>
	{/if}
</div>

{#if data.search || data.count > 0}
	<form class="mb-6 flex max-w-xl gap-2" role="search" data-sveltekit-reset="false">
		<input
			class="input"
			type="search"
			name="q"
			value={data.search}
			placeholder="Search links"
			aria-label="Search links"
		/>
		<button class="button quiet" aria-label="Search"><Search /></button>
	</form>
{/if}

{#if data.search}
	<p class="mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-1">
		<span class="wrap-anywhere" role="status">
			{data.count || 'No'}
			{data.count === 1 ? 'link matches' : 'links match'} “{data.search}”
		</span>
		<a href={resolve('/o/[org]', { org })}>Clear search</a>
	</p>
{/if}

{#if data.links.length > 0}
	<ul class="border-t border-line">
		{#each data.links as link (link.id)}
			<li
				class="flex items-center justify-between gap-4 border-b border-line py-2.5 leading-snug sm:gap-6"
			>
				<div class="min-w-0">
					<div class="flex items-center gap-1.5">
						<a
							class="name text-sm leading-snug sm:text-base"
							href={resolve('/o/[org]/links/[link]', { org, link: link.id })}
						>
							{link.hostname}/<wbr />{link.path}
						</a>
						<CopyButton
							icon
							value={shortUrl(page.url.origin, link.hostname, link.path)}
							label="{link.hostname}/{link.path}"
						/>
					</div>
					<p class="truncate text-sm leading-snug text-faded">{link.destination}</p>
				</div>
				<div class="flex flex-none gap-1.5">
					{#if link.paths > 1}
						<Badge
							icon={Split}
							count={link.paths - 1}
							label={link.paths === 2 ? 'alias' : 'aliases'}
						/>
					{/if}
					<Badge
						icon={MousePointerClick}
						count={link.clicks}
						label={link.clicks === 1 ? 'click' : 'clicks'}
					/>
				</div>
			</li>
		{/each}
	</ul>
	{#if data.pages > 1}
		<nav class="mt-6 grid grid-cols-3 items-center" aria-label="Pages">
			{#if data.page > 1}
				<a
					class="text-button"
					href="{resolve('/o/[org]', { org })}?{query}page={data.page - 1}"
					rel="prev"
				>
					<ChevronLeft />Previous
				</a>
			{/if}
			<span class="col-start-2 text-center">Page {data.page} of {data.pages}</span>
			{#if data.page < data.pages}
				<a
					class="text-button col-start-3 justify-self-end"
					href="{resolve('/o/[org]', { org })}?{query}page={data.page + 1}"
					rel="next"
				>
					Next<ChevronRight />
				</a>
			{/if}
		</nav>
	{/if}
{:else if data.search}
	<!-- The number of matches above says it. -->
{:else if data.hasDomain}
	<p>No links yet.</p>
{:else if data.org.canAdmin}
	<p>
		Links live on a domain. <a href={resolve('/o/[org]/domains', { org })}>Set one up</a> to start.
	</p>
{:else}
	<p>An admin needs to set up a domain before links can be created.</p>
{/if}
