<script lang="ts">
	import Folder from '@lucide/svelte/icons/folder';
	import Inbox from '@lucide/svelte/icons/inbox';
	import Link from '@lucide/svelte/icons/link';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Tag from '@lucide/svelte/icons/tag';
	import Trash from '@lucide/svelte/icons/trash';
	import { resolve } from '$app/paths';
	import ActionMenu from '#lib/components/ActionMenu.svelte';
	import Badge from '#lib/components/Badge.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Drawer from '#lib/components/Drawer.svelte';
	import LabelForm from '#lib/components/LabelForm.svelte';
	import { NO_FOLDER, type TagColor } from '#lib/labels.ts';
	import { toast } from '#lib/toasts.svelte.ts';

	let {
		kind,
		org,
		label,
		hint,
		canEdit = false
	}: {
		kind: 'folder' | 'tag';
		org: string;
		label: { id: string; name: string; color?: TagColor; links: number };
		/** What it is for, where the name alone doesn't tell. */
		hint?: string;
		canEdit?: boolean;
	} = $props();

	let editing = $state(false);
	let deleting = $state(false);

	let Icon = $derived(kind === 'tag' ? Tag : label.id === NO_FOLDER ? Inbox : Folder);
	let links = $derived(`${resolve('/o/[org]', { org })}?${kind}=${label.id}`);
	let noun = $derived(kind === 'tag' ? 'Tag' : 'Folder');
</script>

<!-- The name leads to the links with it, and covers the whole row. -->
<li class="flex-nowrap! hover:bg-white/3">
	<span
		class="-mr-1 grid size-9 flex-none place-items-center rounded-lg border border-line bg-black text-faded"
		style:color={label.color && `var(--color-tag-${label.color})`}
	>
		<Icon class="size-5" />
	</span>
	<div class="min-w-0 flex-1">
		<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved, with a filter added -->
		<a class="name text-ink no-underline hover:underline" href={links}>{label.name}</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{#if hint}<p class="text-sm text-faded">{hint}</p>{/if}
	</div>
	<div class="relative flex flex-none items-center gap-1.5">
		<Badge
			icon={Link}
			count={label.links}
			label={label.links === 1 ? 'link' : 'links'}
			href={links}
		/>
		{#if canEdit}
			<ActionMenu
				label="Actions for {label.name}"
				title={label.name}
				actions={[
					{ icon: Pencil, label: 'Edit', run: () => (editing = true) },
					{ icon: Trash, label: 'Delete', danger: true, run: () => (deleting = true) }
				]}
			/>
		{/if}
	</div>
</li>

{#if canEdit}
	<Drawer title="Edit {kind}" bind:open={editing}>
		<LabelForm
			{kind}
			id={label.id}
			name={label.name}
			color={label.color}
			onsaved={() => {
				editing = false;
				toast(`${noun} saved`);
			}}
		/>
	</Drawer>
	<ConfirmDialog
		title="Delete {kind}"
		action="?/delete"
		fields={{ id: label.id }}
		done="{noun} deleted"
		stay
		bind:open={deleting}
	>
		{#if kind === 'folder'}
			This deletes the folder <strong>{label.name}</strong>. Its links stay and become
			uncategorized.
		{:else}
			This deletes the tag <strong>{label.name}</strong> and takes it off all links, which stay.
		{/if}
	</ConfirmDialog>
{/if}
