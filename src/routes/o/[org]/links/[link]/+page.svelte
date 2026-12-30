<script lang="ts">
	import Archive from '@lucide/svelte/icons/archive';
	import ArchiveRestore from '@lucide/svelte/icons/archive-restore';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import CornerDownRight from '@lucide/svelte/icons/corner-down-right';
	import Folder from '@lucide/svelte/icons/folder';
	import Pencil from '@lucide/svelte/icons/pencil';
	import QrCode from '@lucide/svelte/icons/qr-code';
	import Trash from '@lucide/svelte/icons/trash';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ActionMenu from '#lib/components/ActionMenu.svelte';
	import Analytics from '#lib/components/Analytics.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EditLinkDialog from '#lib/components/EditLinkDialog.svelte';
	import LinkOptionIcons from '#lib/components/LinkOptionIcons.svelte';
	import LinkTags from '#lib/components/LinkTags.svelte';
	import QrCodeDialog from '#lib/components/QrCodeDialog.svelte';
	import SiteIcon from '#lib/components/SiteIcon.svelte';
	import Tooltip from '#lib/components/Tooltip.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { isOver } from '#lib/link-options.ts';
	import { saving } from '#lib/saving.ts';
	import { shortUrl } from '#lib/short-url.ts';
	import { isWebUrl } from '#lib/web-url.ts';
	import type { PageProps } from './$types';

	let { data, params }: PageProps = $props();

	let showingCode = $state(false);
	let editing = $state(false);
	let deleting = $state(false);
	let archiving = $state<HTMLFormElement>();

	let archived = $derived(data.link.state === 'archived');
	let main = $derived(data.link.addresses[0]);
	let name = $derived(`${main.hostname}/${main.path}`);
	const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
</script>

<svelte:head>
	<title>{name} · bub</title>
</svelte:head>

<a class="quiet-link mb-2" href={resolve('/o/[org]', params)}>
	<ChevronLeft />Links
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
		<Tooltip text="QR code">
			{#snippet trigger(props)}
				<button
					{...props}
					class="icon -my-1 -ml-1.5 size-7 text-faded hover:text-ink"
					type="button"
					aria-label="QR code for {name}"
					onclick={() => (showingCode = true)}
				>
					<QrCode class="size-4" />
				</button>
			{/snippet}
		</Tooltip>
		<QrCodeDialog bind:open={showingCode} address={main} icon={data.org.icon} />
		{#if data.org.canEdit}
			<!-- Phones have no room for three buttons above the numbers, so they get a menu. -->
			<span class="ml-auto flex sm:hidden">
				<ActionMenu
					label="Actions for {name}"
					title={name}
					actions={[
						{ icon: Pencil, label: 'Edit', run: () => (editing = true) },
						{
							icon: archived ? ArchiveRestore : Archive,
							label: archived ? 'Unarchive' : 'Archive',
							run: () => archiving?.requestSubmit()
						},
						{ icon: Trash, label: 'Delete', danger: true, run: () => (deleting = true) }
					]}
				/>
			</span>
		{/if}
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
			{#if data.link.folderId}
				·
				<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved, with a filter added -->
				<a
					class="inline-flex min-w-0 items-center gap-1 no-underline hover:text-ink hover:underline"
					href="{resolve('/o/[org]', { org: params.org })}?folder={data.link.folderId}"
					title="Folder"
				>
					<Folder class="size-4 flex-none" /><span class="truncate">{data.link.folderName}</span>
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{/if}
		</p>
		<div class="flex flex-wrap items-center gap-1.5 empty:hidden">
			<LinkTags tags={data.link.tags} org={params.org} />
			<LinkOptionIcons link={data.link} labels />
		</div>
	</div>
	{#if data.org.canEdit}
		<div class="actions max-sm:hidden">
			<button class="button quiet" type="button" onclick={() => (editing = true)}>
				<Pencil />Edit
			</button>
			<form
				method="post"
				action="?/{archived ? 'unarchive' : 'archive'}"
				bind:this={archiving}
				{@attach saving(archived ? 'Link unarchived' : 'Link archived')}
			>
				<button class="button quiet">
					{#if archived}<ArchiveRestore />Unarchive{:else}<Archive />Archive{/if}
				</button>
			</form>
			<ConfirmDialog title="Delete link" action="?/delete" done="Link deleted" bind:open={deleting}>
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
			folders={data.folders}
			tags={data.tags}
			link={data.link}
		/>
	{/if}
</div>

<div class="apart">
	<Analytics analytics={data.analytics} base={resolve('/o/[org]/links/[link]', params)}>
		{#snippet heading()}<h2>Analytics</h2>{/snippet}
	</Analytics>
</div>
