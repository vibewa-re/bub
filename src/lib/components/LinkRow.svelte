<script lang="ts">
	import Archive from '@lucide/svelte/icons/archive';
	import ArchiveRestore from '@lucide/svelte/icons/archive-restore';
	import Check from '@lucide/svelte/icons/check';
	import CornerDownRight from '@lucide/svelte/icons/corner-down-right';
	import MousePointerClick from '@lucide/svelte/icons/mouse-pointer-click';
	import Pencil from '@lucide/svelte/icons/pencil';
	import QrCode from '@lucide/svelte/icons/qr-code';
	import SquareCheck from '@lucide/svelte/icons/square-check';
	import Split from '@lucide/svelte/icons/split';
	import Trash from '@lucide/svelte/icons/trash';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ActionMenu from '#lib/components/ActionMenu.svelte';
	import Badge from '#lib/components/Badge.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import EditLinkDialog from '#lib/components/EditLinkDialog.svelte';
	import LinkOptionIcons from '#lib/components/LinkOptionIcons.svelte';
	import LinkTags from '#lib/components/LinkTags.svelte';
	import QrCodeDialog from '#lib/components/QrCodeDialog.svelte';
	import SiteIcon from '#lib/components/SiteIcon.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import type { Folder, Tag } from '#lib/labels.ts';
	import {
		isOver,
		type Creator,
		type LinkAddress,
		type LinkOptions,
		type LinkState
	} from '#lib/link-options.ts';
	import { saving } from '#lib/saving.ts';
	import { shortUrl } from '#lib/short-url.ts';
	import { isWebUrl, shortenUrl } from '#lib/web-url.ts';

	let {
		link,
		org,
		icon,
		domains,
		folders,
		tags,
		canEdit,
		selected,
		selecting,
		onselect
	}: {
		link: {
			id: string;
			/** The main one comes first, then the aliases. */
			addresses: LinkAddress[];
			destination: string;
			clicks: number;
			createdAt: Date;
			/** Who made it, unless that isn't known. */
			creator: Creator | null;
			state: LinkState;
			folderId: string | null;
			tags: Tag[];
		} & LinkOptions;
		org: string;
		/** The address of the organization's icon, if it has one. */
		icon?: string;
		/** Where its aliases can be. */
		domains: { id: string; hostname: string }[];
		folders: Folder[];
		/** All there are to choose from. */
		tags: Tag[];
		canEdit: boolean;
		selected: boolean;
		/** Whether any link is selected, so that pressing this one selects it too. */
		selecting: boolean;
		/** Selects it or takes it out again, for a `range` with all from the last one. */
		onselect: (range: boolean) => void;
	} = $props();

	let showingCode = $state(false);
	let editing = $state(false);
	let deleting = $state(false);
	let archiving = $state<HTMLFormElement>();

	let main = $derived(link.addresses[0]);
	let name = $derived(`${main.hostname}/${main.path}`);
	let archived = $derived(link.state === 'archived');
	let address = $derived(resolve('/o/[org]/links/[link]', { org, link: link.id }));
	let aliases = $derived(link.addresses.length - 1);

	/** Without the sites' icons, nothing else is in the place of the checkbox. */
	let bare = $derived(!archived && (page.data.siteIcons ?? 'none') === 'none');

	/** How long a finger has to stay on the row to select it, in milliseconds. */
	const HOLD = 500;
	/** How far it may slip meanwhile, in pixels. */
	const SLIP = 10;

	let touch: { x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;
	/** Whether the finger that is on the row, or just left it, has selected it. */
	let held = false;

	function letGo() {
		clearTimeout(touch?.timer);
		touch = null;
	}

	function hold() {
		letGo();
		held = true;
		navigator.vibrate?.(10);
		onselect(false);
	}

	/** Lets a finger that stays on the row select it, which starts selecting without a pointer. */
	const holdable = (row: HTMLElement) => {
		const listening = new AbortController();
		const { signal } = listening;
		row.addEventListener(
			'pointerdown',
			({ pointerType, isPrimary, clientX: x, clientY: y }) => {
				letGo();
				held = false;
				if (pointerType !== 'touch' || !isPrimary || selecting) return;
				touch = { x, y, timer: setTimeout(hold, HOLD) };
			},
			{ signal }
		);
		row.addEventListener(
			'pointermove',
			({ clientX, clientY }) => {
				if (touch && Math.hypot(clientX - touch.x, clientY - touch.y) > SLIP) letGo();
			},
			{ signal }
		);
		for (const end of ['pointerup', 'pointercancel']) row.addEventListener(end, letGo, { signal });
		// Android would open a menu for the link, some devices sooner than the timer runs out.
		row.addEventListener(
			'contextmenu',
			(event) => {
				if (!touch && !held) return;
				event.preventDefault();
				if (touch) hold();
			},
			{ signal }
		);
		// Lifting the finger must not open the link, or take it out of the selection right away.
		row.addEventListener(
			'click',
			(event) => {
				if (!held) return;
				held = false;
				event.preventDefault();
				event.stopPropagation();
			},
			{ signal, capture: true }
		);
		return () => {
			letGo();
			listening.abort();
		};
	};

	const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
	const exact = new Intl.DateTimeFormat('en', {
		dateStyle: 'medium',
		timeStyle: 'long',
		timeZone: 'UTC'
	});
</script>

<!-- The name's link covers the whole row. What else can be clicked lies on top of it. -->
<li
	class={[
		'group gap-3 leading-snug',
		selected ? 'bg-blue-bright/20' : 'hover:bg-white/5',
		canEdit && 'holdable'
	]}
	{@attach canEdit && holdable}
>
	{#if canEdit}
		<!-- The checkbox takes the place of the icon. Phones only have room for it while selecting. -->
		<div
			class={[
				'grid flex-none place-items-center *:[grid-area:1/1]',
				!selecting && 'max-sm:contents'
			]}
		>
			<!-- While selecting, it covers the whole row, with everything that can be clicked there. -->
			<button
				class={[
					'peer grid size-9 place-items-center rounded-lg',
					selecting
						? 'after:absolute after:inset-0 after:z-1'
						: 'relative z-1 group-hover:opacity-100 focus-visible:opacity-100 max-sm:hidden',
					!selecting && !bare && 'opacity-0'
				]}
				type="button"
				role="checkbox"
				aria-checked={selected}
				aria-label="Select {name}"
				onmousedown={(event) => {
					// Shift would select the text in between.
					if (event.shiftKey) event.preventDefault();
				}}
				onclick={(event) => onselect(event.shiftKey)}
			>
				<span class={['tile', selected && 'border-blue-bright bg-blue-bright text-white']}>
					{#if selected}<Check class="size-5" strokeWidth={3} />{/if}
				</span>
			</button>
			<div
				class={[
					'group-hover:opacity-0 peer-focus-visible:opacity-0',
					selecting ? 'opacity-0' : 'max-sm:contents'
				]}
			>
				<SiteIcon url={link.destination} {archived} />
			</div>
		</div>
	{:else}
		<SiteIcon url={link.destination} {archived} />
	{/if}
	<div class="min-w-0 flex-1">
		<div class="flex items-center gap-1">
			<!-- Without enough room, the domain gets cut off first, because the path tells links apart. -->
			<a
				class={[
					'flex min-w-0 font-semibold after:absolute after:inset-0',
					archived || isOver(link.state)
						? 'text-faded line-through'
						: 'no-underline hover:underline'
				]}
				href={address}
				title={name}
			>
				<span class="min-w-6 truncate">{main.hostname}</span><span
					class="max-w-4/5 flex-none truncate"
				>
					/{main.path}
				</span>
			</a>
			<span class="relative flex flex-none">
				<CopyButton
					icon
					text="Copy short link"
					value={shortUrl(page.url.origin, main.hostname, main.path)}
					label={name}
				/>
			</span>
			<span class="relative flex flex-none items-center gap-2 max-md:hidden">
				<LinkOptionIcons {link} />
			</span>
			{#if link.tags.length > 0}
				<span class="relative ml-1 flex min-w-0 gap-1 max-lg:hidden">
					<LinkTags tags={link.tags} {org} />
				</span>
			{/if}
		</div>
		<!-- Phones have no room for all of it on one line. -->
		<div class="flex gap-x-1.5 text-sm text-faded max-md:flex-wrap">
			<span class="flex min-w-0 items-center gap-1.5 max-md:w-full">
				<CornerDownRight class="size-3.5 flex-none" />
				<!-- Too thin for fingers, which open the link's page instead. The address is there too. -->
				<!-- eslint-disable svelte/no-navigation-without-resolve -- leads to another site -->
				<a
					class="relative truncate no-underline pointer-coarse:pointer-events-none hover:text-ink hover:underline"
					href={link.destination}
					title={link.destination}
					target={isWebUrl(link.destination) ? '_blank' : undefined}
					rel="external noreferrer"
				>
					{shortenUrl(link.destination)}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</span>
			<span class="flex min-w-0 items-center gap-x-1 md:gap-x-1.5 md:max-w-1/2 md:flex-none">
				<span class="max-md:hidden">·</span>
				{#if link.creator}
					<UserAvatar
						class="size-4 text-[0.6rem]"
						name={link.creator.name}
						src={link.creator.avatar}
					/>
					<span class="truncate" title="Created by {link.creator.name}">
						<span class="sr-only">Created by</span>
						{link.creator.name}
					</span>
					<span>·</span>
				{/if}
				<time
					class="flex-none"
					datetime={link.createdAt.toISOString()}
					title="Created {exact.format(link.createdAt)}"
				>
					{date.format(link.createdAt)}
				</time>
			</span>
			<span class="relative flex items-center gap-2 empty:hidden md:hidden">
				<LinkOptionIcons {link} />
			</span>
		</div>
		{#if link.tags.length > 0}
			<div class="relative mt-1 flex w-fit max-w-full flex-wrap gap-1 lg:hidden">
				<LinkTags tags={link.tags} {org} />
			</div>
		{/if}
	</div>
	<div class="relative flex flex-none items-center gap-1.5">
		{#if aliases > 0}
			<span class="max-sm:hidden">
				<Badge icon={Split} count={aliases} label={aliases === 1 ? 'alias' : 'aliases'} />
			</span>
		{/if}
		<Badge
			icon={MousePointerClick}
			count={link.clicks}
			label={link.clicks === 1 ? 'click' : 'clicks'}
			href={address}
		/>
		{#if canEdit}
			<form
				method="post"
				action="{address}?/{archived ? 'unarchive' : 'archive'}"
				hidden
				bind:this={archiving}
				{@attach saving(archived ? 'Link unarchived' : 'Link archived')}
			></form>
		{/if}
		<ActionMenu
			label="Actions for {name}"
			title={name}
			actions={[
				{ icon: QrCode, label: 'QR code', run: () => (showingCode = true) },
				...(canEdit
					? [
							{ icon: SquareCheck, label: 'Select', run: () => onselect(false) },
							{ icon: Pencil, label: 'Edit', run: () => (editing = true) },
							{
								icon: archived ? ArchiveRestore : Archive,
								label: archived ? 'Unarchive' : 'Archive',
								run: () => archiving?.requestSubmit()
							},
							{ icon: Trash, label: 'Delete', danger: true, run: () => (deleting = true) }
						]
					: [])
			]}
		/>
	</div>
</li>

<QrCodeDialog bind:open={showingCode} address={main} {icon} />

{#if canEdit}
	<EditLinkDialog bind:open={editing} {address} {domains} {folders} {tags} {link} />
	<ConfirmDialog
		title="Delete link"
		action="{address}?/delete"
		done="Link deleted"
		stay
		bind:open={deleting}
	>
		This deletes <strong>{name}</strong> and its click history.
	</ConfirmDialog>
{/if}

<style>
	/* Holding a finger on the row selects it, instead of its text or a preview of its link. */
	@media (pointer: coarse) {
		.holdable {
			-webkit-touch-callout: none;
			-webkit-user-select: none;
			user-select: none;
		}
	}
</style>
