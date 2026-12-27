<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import CornerDownRight from '@lucide/svelte/icons/corner-down-right';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash from '@lucide/svelte/icons/trash';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ClickChart from '#lib/components/ClickChart.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EditLinkDialog from '#lib/components/EditLinkDialog.svelte';
	import LinkOptionIcons from '#lib/components/LinkOptionIcons.svelte';
	import SiteIcon from '#lib/components/SiteIcon.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { isOver } from '#lib/link-options.ts';
	import { shortUrl } from '#lib/short-url.ts';
	import type { PageProps } from './$types';

	let { data, params }: PageProps = $props();

	let editing = $state(false);

	let periods = $derived([
		{ days: null, label: data.retentionDays ? `Last ${data.retentionDays} days` : 'All time' },
		...(data.retentionDays === 30 ? [] : [{ days: 30, label: 'Last 30 days' }]),
		{ days: 7, label: 'Last 7 days' }
	]);

	let name = $derived(`${data.link.hostname}/${data.link.paths[0]}`);
	const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });

	let { total } = $derived(data.statistics);
</script>

<svelte:head>
	<title>{name} · bub</title>
</svelte:head>

<a
	class="mb-5 inline-flex items-center gap-1 text-sm text-faded no-underline hover:text-ink"
	href={resolve('/o/[org]', params)}
>
	<ChevronLeft class="size-4" />Links
</a>

<div class="flex flex-wrap items-center gap-x-6 gap-y-4">
	<div class="flex min-w-0 flex-1 basis-80 items-center gap-3">
		<SiteIcon url={data.link.destination} phones />
		<h1 class={['text-2xl sm:text-3xl', isOver(data.link.state) && 'text-faded line-through']}>
			{name}
		</h1>
		<CopyButton
			icon
			value={shortUrl(page.url.origin, data.link.hostname, data.link.paths[0])}
			label={name}
		/>
	</div>
	<div class="grid w-full gap-2.5 sm:order-last">
		<p class="flex items-center gap-1.5 text-faded">
			<CornerDownRight class="size-4 flex-none" />
			<!-- eslint-disable svelte/no-navigation-without-resolve -- leads to another site -->
			<a
				class="wrap-anywhere no-underline hover:text-ink hover:underline"
				href={data.link.destination}
				target="_blank"
				rel="external noreferrer"
			>
				{data.link.destination}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</p>
		<p class="flex flex-wrap items-center gap-1.5 text-sm text-faded">
			{#if data.link.creator}
				Created by
				<UserAvatar
					class="size-5 text-xs"
					name={data.link.creator.name}
					src={data.link.creator.avatar}
				/>
				{data.link.creator.name}
			{:else}
				Created
			{/if}
			on {date.format(data.link.createdAt)}
		</p>
		<div class="flex flex-wrap items-center gap-1.5 empty:hidden">
			<LinkOptionIcons link={data.link} labels />
		</div>
	</div>
	{#if data.org.canEdit}
		<div class="flex gap-2.5">
			<button class="button px-4" type="button" onclick={() => (editing = true)}>
				<Pencil />Edit
			</button>
			<ConfirmDialog title="Delete link" action="?/delete" done="Link deleted">
				{#snippet trigger(props)}
					<button {...props} class="button quiet px-4"><Trash />Delete</button>
				{/snippet}
				This deletes <strong>{name}</strong> and its click history.
			</ConfirmDialog>
		</div>
		<EditLinkDialog
			bind:open={editing}
			address={resolve('/o/[org]/links/[link]', params)}
			link={data.link}
		/>
	{/if}
</div>

<section class="mt-10 grid gap-5 rounded-xl border border-line bg-field p-4 sm:p-6">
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
