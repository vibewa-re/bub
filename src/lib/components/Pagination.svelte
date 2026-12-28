<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { page as current } from '$app/state';

	let {
		count,
		page,
		pages,
		limit,
		offset,
		noun
	}: {
		count: number;
		page: number;
		pages: number;
		limit: number;
		offset: number;
		/** What is being counted, in the singular. */
		noun: string;
	} = $props();

	let last = $derived(Math.min(offset + limit, count));

	/** Keeps the search and filters. Names that start with a slash are form actions. */
	function to(target: number): `?${string}` {
		const kept = [...current.url.searchParams].filter(
			([name]) => name !== 'page' && !name.startsWith('/')
		);
		return `?${new URLSearchParams([...kept, ['page', String(target)]]).toString()}`;
	}
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -- the links only change the query -->
{#if count > 0}
	<div class="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-faded">
		<p class="text-sm tabular-nums">
			{#if pages > 1}
				Showing {offset + 1}–{last} of {count} {noun}s
			{:else}
				{count} {count === 1 ? noun : `${noun}s`}
			{/if}
		</p>
		{#if pages > 1}
			<nav class="flex items-center gap-3 text-sm" aria-label="Pages">
				{#if page > 1}
					<a class="page-link" href={to(page - 1)} rel="prev"><ChevronLeft />Previous</a>
				{:else}
					<span class="page-link opacity-40"><ChevronLeft />Previous</span>
				{/if}
				<span class="tabular-nums">Page {page} of {pages}</span>
				{#if page < pages}
					<a class="page-link" href={to(page + 1)} rel="next">Next<ChevronRight /></a>
				{:else}
					<span class="page-link opacity-40">Next<ChevronRight /></span>
				{/if}
			</nav>
		{/if}
	</div>
{/if}
