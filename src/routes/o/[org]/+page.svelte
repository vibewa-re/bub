<script lang="ts">
	import MousePointerClick from '@lucide/svelte/icons/mouse-pointer-click';
	import Plus from '@lucide/svelte/icons/plus';
	import Split from '@lucide/svelte/icons/split';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Badge from '#lib/components/Badge.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import { shortUrl } from '#lib/short-url.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let org = $derived(data.org.slug);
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
{:else if data.hasDomain}
	<p>No links yet.</p>
{:else if data.org.canAdmin}
	<p>
		Links live on a domain. <a href={resolve('/o/[org]/domains', { org })}>Set one up</a> to start.
	</p>
{:else}
	<p>An admin needs to set up a domain before links can be created.</p>
{/if}
