<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ClickChart from '#lib/components/ClickChart.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import LinkForm from '#lib/components/LinkForm.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import { shortUrl } from '#lib/short-url.ts';
	import type { PageProps } from './$types';

	let { data, params, form }: PageProps = $props();

	let periods = $derived([
		{ days: null, label: data.retentionDays ? `Last ${data.retentionDays} days` : 'All time' },
		...(data.retentionDays === 30 ? [] : [{ days: 30, label: 'Last 30 days' }]),
		{ days: 7, label: 'Last 7 days' }
	]);

	let name = $derived(`${data.link.hostname}/${data.link.paths[0]}`);
	let { total } = $derived(data.statistics);
	let initial = $derived(
		form?.values ?? { ...data.link, paths: data.link.paths.map((path) => `/${path}`) }
	);
</script>

<svelte:head>
	<title>{name} · bub</title>
</svelte:head>

<div class="mb-8 flex items-baseline gap-4">
	<h1>{name}</h1>
	<CopyButton
		value={shortUrl(page.url.origin, data.link.hostname, data.link.paths[0])}
		label={name}
	/>
</div>

{#if data.org.canEdit}
	<LinkForm action="?/save" submit="Save" message={form?.message} {initial} />
{:else}
	<p class="wrap-anywhere">{data.link.destination}</p>
{/if}

<section class="my-12 grid max-w-xl gap-5">
	<h2>{total} {total === 1 ? 'click' : 'clicks'}</h2>
	<nav class="flex flex-wrap gap-x-5 gap-y-1" aria-label="Period">
		{#each periods as { days, label } (label)}
			<a
				class="font-medium decoration-2 not-hover:not-current:no-underline"
				href="{resolve('/o/[org]/links/[link]', params)}{days ? `?days=${days}` : ''}"
				aria-current={data.days === days ? 'true' : undefined}
				data-sveltekit-reset="false"
			>
				{label}
			</a>
		{/each}
	</nav>

	<ClickChart unit={data.statistics.unit} bars={data.statistics.bars} />

	<table class="table">
		<thead>
			<tr>
				<th scope="col">Path</th>
				<th scope="col">Clicks</th>
			</tr>
		</thead>
		<tbody>
			{#each data.statistics.paths as row (row.path)}
				<tr class={{ 'text-faded': row.removed }}>
					<td>/{row.path}{row.removed ? ' (removed)' : ''}</td>
					<td>{row.clicks}</td>
				</tr>
			{/each}
		</tbody>
	</table>

	{#if total > 0}
		<table class="table">
			<thead>
				<tr>
					<th scope="col">Came from</th>
					<th scope="col">Clicks</th>
				</tr>
			</thead>
			<tbody>
				{#each data.statistics.referrers as row (row.site)}
					<tr class={{ 'text-faded': !row.site }}>
						<td>{row.site || 'Direct or unknown'}</td>
						<td>{row.clicks}</td>
					</tr>
				{/each}
				{#if data.statistics.otherReferrers > 0}
					<tr class="text-faded">
						<td>Other sites</td>
						<td>{data.statistics.otherReferrers}</td>
					</tr>
				{/if}
			</tbody>
		</table>
	{/if}
</section>

{#if data.org.canEdit}
	<ConfirmDialog title="Delete link" action="?/delete">
		{#snippet trigger(props)}
			<button {...props} class="text-button error">Delete link</button>
		{/snippet}
		This deletes <strong>{name}</strong> and its click history.
	</ConfirmDialog>
{/if}
