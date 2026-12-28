<script lang="ts">
	import Archive from '@lucide/svelte/icons/archive';
	import ArchiveRestore from '@lucide/svelte/icons/archive-restore';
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
	import { saving } from '#lib/saving.ts';
	import { shortUrl } from '#lib/short-url.ts';
	import { isWebUrl } from '#lib/web-url.ts';
	import type { PageProps } from './$types';

	let { data, params }: PageProps = $props();

	let editing = $state(false);

	let periods = $derived([
		{ days: null, label: data.retentionDays ? `Last ${data.retentionDays} days` : 'All time' },
		...(data.retentionDays === 30 ? [] : [{ days: 30, label: 'Last 30 days' }]),
		{ days: 7, label: 'Last 7 days' }
	]);

	let archived = $derived(data.link.state === 'archived');
	let main = $derived(data.link.addresses[0]);
	let name = $derived(`${main.hostname}/${main.path}`);
	const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });

	let { total } = $derived(data.statistics);
	let period = $derived(data.days ?? data.retentionDays);
	let heading = $derived.by(() => {
		if (total > 0) return `${total} ${total === 1 ? 'click' : 'clicks'}`;
		return period ? `No clicks in the last ${period} days` : 'No clicks yet';
	});
</script>

<svelte:head>
	<title>{name} · bub</title>
</svelte:head>

<a
	class="tap mb-2 inline-flex items-center gap-1 text-sm text-faded no-underline hover:text-ink"
	href={resolve('/o/[org]', params)}
>
	<ChevronLeft class="size-4" />Links
</a>

<div class="flex flex-wrap items-center gap-x-6 gap-y-3">
	<div class="flex min-w-0 flex-1 basis-80 items-center gap-2.5">
		<SiteIcon url={data.link.destination} phones {archived} />
		<h1
			class={[
				'text-xl sm:text-2xl',
				(archived || isOver(data.link.state)) && 'text-faded line-through'
			]}
		>
			{name}
		</h1>
		<CopyButton
			icon
			text="Copy short link"
			value={shortUrl(page.url.origin, main.hostname, main.path)}
			label={name}
		/>
	</div>
	<div class="grid w-full gap-1.5 sm:order-last">
		<p class="flex items-center gap-1.5 text-faded">
			<CornerDownRight class="size-4 flex-none" />
			<!-- eslint-disable svelte/no-navigation-without-resolve -- leads to another site -->
			<a
				class="wrap-anywhere no-underline hover:text-ink hover:underline"
				href={data.link.destination}
				target={isWebUrl(data.link.destination) ? '_blank' : undefined}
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
		<div class="flex flex-wrap gap-2.5">
			<button class="button quiet" type="button" onclick={() => (editing = true)}>
				<Pencil />Edit
			</button>
			<form
				method="post"
				action="?/{archived ? 'unarchive' : 'archive'}"
				{@attach saving(archived ? 'Link unarchived' : 'Link archived')}
			>
				<button class="button quiet">
					{#if archived}<ArchiveRestore />Unarchive{:else}<Archive />Archive{/if}
				</button>
			</form>
			<ConfirmDialog title="Delete link" action="?/delete" done="Link deleted">
				{#snippet trigger(props)}
					<button {...props} class="button quiet"><Trash />Delete</button>
				{/snippet}
				This deletes <strong>{name}</strong> and its click history.
			</ConfirmDialog>
		</div>
		<EditLinkDialog
			bind:open={editing}
			address={resolve('/o/[org]/links/[link]', params)}
			domains={data.domains}
			link={data.link}
		/>
	{/if}
</div>

<section class="mt-5 grid gap-3 rounded-xl border border-line bg-field p-3 sm:p-5">
	<h2>{heading}</h2>
	<!-- Without any clicks at all, a shorter period has none either. -->
	{#if total > 0 || data.days}
		<nav class="flex flex-wrap gap-x-5 gap-y-1" aria-label="Period">
			{#each periods as { days, label } (label)}
				<a
					class="tap font-medium decoration-2 not-hover:not-current:no-underline"
					href="{resolve('/o/[org]/links/[link]', params)}{days ? `?days=${days}` : ''}"
					aria-current={data.days === days ? 'true' : undefined}
					data-sveltekit-reset="false"
				>
					{label}
				</a>
			{/each}
		</nav>
	{/if}

	{#if total > 0}
		<ClickChart unit={data.statistics.unit} bars={data.statistics.bars} />

		<!-- A single address has all the clicks, which the heading already says. -->
		{#if data.statistics.addresses.length > 1}
			<table class="table">
				<thead>
					<tr>
						<th scope="col">{data.statistics.sameDomain ? 'Path' : 'Short link'}</th>
						<th scope="col">Clicks</th>
					</tr>
				</thead>
				<tbody>
					{#each data.statistics.addresses as row (row.label)}
						<tr class={{ 'text-faded': row.removed }}>
							<td>{row.label}{row.removed ? ' (removed)' : ''}</td>
							<td>{row.clicks}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}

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
