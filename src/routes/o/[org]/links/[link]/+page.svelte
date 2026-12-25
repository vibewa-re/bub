<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ClickChart from '#lib/components/ClickChart.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import LinkForm from '#lib/components/LinkForm.svelte';
	import { shortUrl } from '#lib/short-url.ts';
	import type { PageProps } from './$types';

	let { data, params, form }: PageProps = $props();

	const periods = [
		{ days: null, label: 'All time' },
		{ days: 30, label: 'Last 30 days' },
		{ days: 7, label: 'Last 7 days' }
	];

	let name = $derived(`${data.link.hostname}/${data.link.paths[0]}`);
	let { total } = $derived(data.statistics);
	let initial = $derived(
		form?.values ?? { ...data.link, paths: data.link.paths.map((path) => `/${path}`) }
	);
</script>

<svelte:head>
	<title>{name} · bub</title>
</svelte:head>

<div class="heading">
	<h1>{name}</h1>
	<CopyButton
		value={shortUrl(page.url.origin, data.link.hostname, data.link.paths[0])}
		label={name}
	/>
</div>

{#if data.org.canEdit}
	<LinkForm action="?/save" submit="Save" message={form?.message} {initial} />
{:else}
	<p class="destination">{data.link.destination}</p>
{/if}

<section class="narrow">
	<h2>{total} {total === 1 ? 'click' : 'clicks'}</h2>
	<nav aria-label="Period">
		{#each periods as { days, label } (label)}
			<a
				href="{resolve('/o/[org]/links/[link]', params)}{days ? `?days=${days}` : ''}"
				aria-current={data.days === days ? 'true' : undefined}
				data-sveltekit-noscroll
			>
				{label}
			</a>
		{/each}
	</nav>

	<ClickChart unit={data.statistics.unit} bars={data.statistics.bars} />

	<table>
		<thead>
			<tr><th scope="col">Path</th><th scope="col">Clicks</th></tr>
		</thead>
		<tbody>
			{#each data.statistics.paths as row (row.path)}
				<tr class={{ faded: row.removed }}>
					<td>/{row.path}{row.removed ? ' (removed)' : ''}</td>
					<td>{row.clicks}</td>
				</tr>
			{/each}
		</tbody>
	</table>

	{#if total > 0}
		<table>
			<thead>
				<tr><th scope="col">Came from</th><th scope="col">Clicks</th></tr>
			</thead>
			<tbody>
				{#each data.statistics.referrers as row (row.site)}
					<tr class={{ faded: !row.site }}>
						<td>{row.site || 'Direct or unknown'}</td>
						<td>{row.clicks}</td>
					</tr>
				{/each}
				{#if data.statistics.otherReferrers > 0}
					<tr class="faded"><td>Other sites</td><td>{data.statistics.otherReferrers}</td></tr>
				{/if}
			</tbody>
		</table>
	{/if}
</section>

{#if data.org.canEdit}
	<form
		method="post"
		action="?/delete"
		onsubmit={(event) => {
			if (!confirm(`Delete ${name} and its click history?`)) event.preventDefault();
		}}
	>
		<button class="text-button error">Delete link</button>
	</form>
{/if}

<style>
	.heading {
		display: flex;
		gap: 1rem;
		align-items: baseline;
		margin-bottom: 1.75rem;
	}

	section {
		display: grid;
		gap: 1.25rem;
		margin: 3rem 0;
	}

	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1.25rem;
	}

	nav a {
		font-weight: 500;
		text-decoration: none;
	}

	nav a:is(:hover, [aria-current]) {
		text-decoration: underline;
		text-decoration-thickness: 0.16em;
	}

	table {
		width: 100%;
		border-collapse: collapse;
	}

	th,
	td {
		padding: 0.55rem 0;
		border-bottom: 1px solid var(--line);
		text-align: left;
		overflow-wrap: anywhere;
	}

	th {
		font-weight: 500;
		color: var(--faded);
	}

	th:last-child,
	td:last-child {
		padding-left: 1rem;
		text-align: right;
		overflow-wrap: normal;
		font-variant-numeric: tabular-nums;
	}

	.faded {
		color: var(--faded);
	}

	.destination {
		overflow-wrap: anywhere;
	}
</style>
