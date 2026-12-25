<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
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
		<a class="button" href={resolve('/o/[org]/links/new', { org })}>New link</a>
	{/if}
</div>

{#if data.links.length > 0}
	<ul>
		{#each data.links as link (link.id)}
			<li>
				<div class="short">
					<a href={resolve('/o/[org]/links/[link]', { org, link: link.id })}>
						{link.hostname}/{link.path}
					</a>
					<CopyButton
						value={shortUrl(page.url.origin, link.hostname, link.path)}
						label="{link.hostname}/{link.path}"
					/>
				</div>
				<span class="destination">{link.destination}</span>
				<span class="numbers">
					{link.clicks}
					{link.clicks === 1 ? 'click' : 'clicks'}{#if link.paths > 1}, {link.paths} paths{/if}
				</span>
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

<style>
	ul {
		padding: 0;
		border-top: 1px solid var(--line);
		list-style: none;
	}

	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 0.1rem 1.5rem;
		padding: 0.9rem 0;
		border-bottom: 1px solid var(--line);
	}

	.short {
		display: flex;
		gap: 1rem;
		align-items: baseline;
	}

	.short a {
		font-size: 1.2rem;
		font-weight: 600;
		color: var(--accent);
		overflow-wrap: anywhere;
	}

	.destination {
		grid-row: 2;
		overflow: hidden;
		color: var(--faded);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.numbers {
		grid-row: 1 / 3;
		grid-column: 2;
		align-self: center;
		font-variant-numeric: tabular-nums;
	}

	@media (max-width: 40rem) {
		li {
			grid-template-columns: minmax(0, 1fr);
		}

		.numbers {
			grid-row: 3;
			grid-column: 1;
		}
	}
</style>
