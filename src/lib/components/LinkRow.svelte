<script lang="ts">
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import CornerDownRight from '@lucide/svelte/icons/corner-down-right';
	import MousePointerClick from '@lucide/svelte/icons/mouse-pointer-click';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Split from '@lucide/svelte/icons/split';
	import Trash from '@lucide/svelte/icons/trash';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ActionMenu from '#lib/components/ActionMenu.svelte';
	import Badge from '#lib/components/Badge.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import EditLinkDialog from '#lib/components/EditLinkDialog.svelte';
	import LinkOptionIcons from '#lib/components/LinkOptionIcons.svelte';
	import SiteIcon from '#lib/components/SiteIcon.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { isOver, type Creator, type LinkOptions, type LinkState } from '#lib/link-options.ts';
	import { shortUrl } from '#lib/short-url.ts';
	import { shortenUrl } from '#lib/web-url.ts';

	let {
		link,
		org,
		canEdit
	}: {
		link: {
			id: string;
			hostname: string;
			paths: string[];
			destination: string;
			clicks: number;
			createdAt: Date;
			/** Who made it, unless that isn't known. */
			creator: Creator | null;
			state: LinkState;
		} & LinkOptions;
		org: string;
		canEdit: boolean;
	} = $props();

	let editing = $state(false);
	let deleting = $state(false);

	let name = $derived(`${link.hostname}/${link.paths[0]}`);
	let address = $derived(resolve('/o/[org]/links/[link]', { org, link: link.id }));
	let aliases = $derived(link.paths.length - 1);

	const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
	const exact = new Intl.DateTimeFormat('en', {
		dateStyle: 'medium',
		timeStyle: 'long',
		timeZone: 'UTC'
	});
</script>

<!-- The name's link covers the whole row. What else can be clicked lies on top of it. -->
<li
	class="relative flex items-center gap-3 border-b border-line px-3 py-2 leading-snug last:border-b-0 hover:bg-white/3 sm:px-4"
>
	<SiteIcon url={link.destination} />
	<div class="min-w-0 flex-1">
		<div class="flex items-center gap-1">
			<!-- Without enough room, the domain gets cut off first, because the path tells links apart. -->
			<a
				class={[
					'flex min-w-0 font-semibold after:absolute after:inset-0',
					isOver(link.state) ? 'text-faded line-through' : 'no-underline hover:underline'
				]}
				href={address}
				title={name}
			>
				<span class="min-w-6 truncate">{link.hostname}</span><span
					class="max-w-4/5 flex-none truncate"
				>
					/{link.paths[0]}
				</span>
			</a>
			<span class="relative flex flex-none">
				<CopyButton
					icon
					text="Copy short link"
					value={shortUrl(page.url.origin, link.hostname, link.paths[0])}
					label={name}
				/>
			</span>
			<span class="relative flex flex-none items-center gap-2 max-md:hidden">
				<LinkOptionIcons {link} />
			</span>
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
					target="_blank"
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
	</div>
	<div class="relative flex flex-none items-center gap-1.5">
		{#if aliases > 0}
			<span class="max-sm:hidden">
				<Badge
					icon={Split}
					count={aliases}
					label={aliases === 1 ? 'alias' : 'aliases'}
					href={address}
				/>
			</span>
		{/if}
		<Badge
			icon={MousePointerClick}
			count={link.clicks}
			label={link.clicks === 1 ? 'click' : 'clicks'}
			href={address}
		/>
		{#if canEdit}
			<ActionMenu
				label="Actions for {name}"
				title={name}
				actions={[
					{ icon: Pencil, label: 'Edit', run: () => (editing = true) },
					{ icon: ChartColumn, label: 'Statistics', run: () => void goto(address) },
					{ icon: Trash, label: 'Delete', danger: true, run: () => (deleting = true) }
				]}
			/>
		{/if}
	</div>
</li>

{#if canEdit}
	<EditLinkDialog bind:open={editing} {address} {link} />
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
