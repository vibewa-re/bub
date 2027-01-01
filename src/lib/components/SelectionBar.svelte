<script lang="ts">
	import Archive from '@lucide/svelte/icons/archive';
	import ArchiveRestore from '@lucide/svelte/icons/archive-restore';
	import Check from '@lucide/svelte/icons/check';
	import Folder from '@lucide/svelte/icons/folder';
	import FolderInput from '@lucide/svelte/icons/folder-input';
	import Minus from '@lucide/svelte/icons/minus';
	import TagIcon from '@lucide/svelte/icons/tag';
	import Trash from '@lucide/svelte/icons/trash';
	import X from '@lucide/svelte/icons/x';
	import type { Component } from 'svelte';
	import { applyAction, deserialize, type ActionResult } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Drawer from '#lib/components/Drawer.svelte';
	import { NO_FOLDER, NO_FOLDER_NAME, type Folder as FolderType, type Tag } from '#lib/labels.ts';
	import { MAX_AT_ONCE, type SelectableLink } from '#lib/link-options.ts';
	import { toast } from '#lib/toasts.svelte.ts';

	let {
		links,
		org,
		folders,
		tags,
		elsewhere,
		all,
		paged,
		matching,
		progress = $bindable(),
		onselectpage,
		onselectmatching,
		onchanged,
		onclear
	}: {
		/** Those that are selected, which is at least one. */
		links: SelectableLink[];
		org: string;
		folders: FolderType[];
		tags: Tag[];
		/** How many of them the page doesn't show, because of its number, search or filters. */
		elsewhere: number;
		/** Whether all that the page shows are selected. */
		all: boolean;
		/** Whether there are more pages than this one. */
		paged: boolean;
		/** How many links there are on all pages, unless every one of them is selected already. */
		matching: number | null;
		/** How many links are through while an action runs, or null when none does. */
		progress: number | null;
		onselectpage: () => void;
		/** Selects what is on all pages. */
		onselectmatching: () => Promise<void>;
		/** Runs with the ids of the links that an action has changed. */
		onchanged: (ids: string[]) => void;
		onclear: () => void;
	} = $props();

	let moving = $state(false);
	let tagging = $state(false);
	let deleting = $state(false);
	/** Whether the links of all pages are on their way. */
	let finding = $state(false);
	/** What was chosen for tags since the dialog opened: whether all of the links get them or none. */
	let changes = $state.raw<Record<string, boolean | undefined>>({});

	let noun = $derived(links.length === 1 ? 'link' : `${links.length} links`);
	let count = $derived(links.length === 1 ? 'Link' : `${links.length} links`);
	let list = $derived(resolve('/o/[org]', { org }));
	let archived = $derived(links.every(({ state }) => state === 'archived'));
	/** The folder that all of them are in, if it is the same one. */
	let folder = $derived(
		links.every(({ folderId }) => folderId === links[0].folderId)
			? (links[0].folderId ?? NO_FOLDER)
			: undefined
	);

	/** Whether all of the links have a tag, or 'mixed' for only some of them. */
	function before(tag: string): boolean | 'mixed' {
		const having = links.filter((link) => link.tags.some(({ id }) => id === tag)).length;
		return having === links.length || (having > 0 && 'mixed');
	}
	let choices = $derived(tags.map((tag) => ({ ...tag, on: changes[tag.id] ?? before(tag.id) })));
	const changed = (to: boolean) =>
		tags.filter(({ id }) => changes[id] === to && before(id) !== to).map(({ id }) => id);
	let added = $derived(changed(true));
	let removed = $derived(changed(false));

	/**
	 * Runs a form action for all of the links, one request after the other because each only takes
	 * so many. If one fails, the links that are left stay selected to try again.
	 */
	async function change(action: string, message: string, fields: Record<string, string> = {}) {
		if (progress !== null) return;
		moving = tagging = false;
		const target = `${list}?/${action}`;
		const ids = links.map(({ id }) => id);
		let done = 0;
		let problem = '';
		progress = 0;
		while (done < ids.length && !problem) {
			const batch = ids.slice(done, done + MAX_AT_ONCE);
			const result = await send(target, { ...fields, links: batch.join(',') });
			if (result?.type === 'success') {
				done += batch.length;
				progress = done;
			} else if (result?.type === 'redirect') {
				// The session is over.
				progress = null;
				await applyAction(result);
				return;
			} else {
				const reason: unknown = result?.type === 'failure' && result.data?.message;
				problem = typeof reason === 'string' ? reason : "That didn't work. Try again.";
			}
		}
		await refreshAll();
		progress = null;
		onchanged(ids.slice(0, done));
		if (!problem) toast(message);
		else {
			const partly = done > 0 ? `Only ${done} of ${ids.length} links are done. ` : '';
			toast(partly + problem, { tone: 'error' });
		}
	}

	/** Returns null when the server can't be reached. */
	async function send(
		target: string,
		fields: Record<string, string>
	): Promise<ActionResult | null> {
		try {
			const response = await fetch(target, {
				method: 'POST',
				headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
				body: new URLSearchParams(fields)
			});
			return deserialize(await response.text());
		} catch {
			return null;
		}
	}

	async function selectMatching() {
		finding = true;
		await onselectmatching();
		finding = false;
	}
</script>

{#snippet action(Icon: Component, label: string, run: () => void, danger = false)}
	<!-- Phones get the name below the icon, for all of them to fit next to each other. -->
	<button
		class={[
			'flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 font-medium hover:bg-white/10 max-sm:min-h-12 max-sm:flex-1 max-sm:flex-col max-sm:gap-0.5 max-sm:px-1 max-sm:text-xs sm:pointer-coarse:min-h-11',
			danger && 'text-red'
		]}
		type="button"
		onclick={run}
	>
		<Icon class="size-5 flex-none" />{label}
	</button>
{/snippet}

<!-- Keeps the end of the page clear of the bar. -->
<div class="h-30 sm:h-16" aria-hidden="true"></div>

<div
	class="selection-bar pointer-events-none fixed z-5 flex justify-center"
	role="toolbar"
	aria-label="Actions for the selected links"
>
	<div
		class="bar pointer-events-auto flex items-center gap-x-1 rounded-xl border border-line bg-muted/70 p-1.5 text-ink shadow-2xl backdrop-blur-md max-sm:w-full max-sm:flex-wrap max-sm:gap-y-2"
		inert={progress !== null}
		aria-busy={progress !== null}
	>
		<button class="icon" type="button" aria-label="Clear selection" onclick={onclear}><X /></button>
		<span class="px-1 font-semibold whitespace-nowrap tabular-nums" role="status">
			{#if progress === null}
				{links.length} selected
			{:else}
				{progress} of {links.length} done
			{/if}
		</span>
		{#if progress !== null}
			<!-- Nothing to select while an action runs. -->
		{:else if !all}
			<button
				class="text-button px-1.5 text-sm max-sm:ml-auto"
				type="button"
				onclick={onselectpage}
			>
				Select {paged ? 'page' : 'all'}
			</button>
		{:else if matching !== null}
			<button
				class="text-button px-1.5 text-sm tabular-nums disabled:cursor-progress disabled:opacity-60 max-sm:ml-auto"
				type="button"
				disabled={finding}
				onclick={selectMatching}
			>
				Select all {matching}
			</button>
		{/if}
		<div
			class={[
				'flex max-sm:w-full sm:ml-2 sm:border-l sm:border-field-line/50 sm:pl-2',
				progress !== null && 'opacity-50'
			]}
		>
			{@render action(FolderInput, 'Move', () => (moving = true))}
			{@render action(TagIcon, 'Tag', () => {
				changes = {};
				tagging = true;
			})}
			{#if archived}
				{@render action(
					ArchiveRestore,
					'Unarchive',
					() => void change('unarchive', `${count} unarchived`)
				)}
			{:else}
				{@render action(Archive, 'Archive', () => void change('archive', `${count} archived`))}
			{/if}
			{@render action(Trash, 'Delete', () => (deleting = true), true)}
		</div>
	</div>
</div>

<Drawer title="Move {noun} to a folder" narrow menu bind:open={moving}>
	{#if folders.length > 0}
		<div class="-mx-2.5 grid sm:pb-2">
			{#each [{ id: NO_FOLDER, name: NO_FOLDER_NAME }, ...folders] as { id, name } (id)}
				<button
					class="menu-link hover:bg-muted"
					type="button"
					onclick={() => void change('move', `${count} moved to ${name}`, { folder: id })}
				>
					<Folder class="text-faded" />
					<span class="truncate">{name}</span>
					{#if folder === id}
						<Check class="ml-auto text-blue-soft" /><span class="sr-only">(current)</span>
					{/if}
				</button>
			{/each}
		</div>
	{:else}
		<div class="grid gap-3 pb-2">
			<p>There are no folders yet.</p>
			<a class="button quiet" href={resolve('/o/[org]/folders', { org })}>Go to Folders</a>
		</div>
	{/if}
</Drawer>

<Drawer title="Tag {noun}" narrow bind:open={tagging}>
	{#if tags.length > 0}
		<form
			class="form"
			onsubmit={(event) => {
				event.preventDefault();
				void change('tag', 'Tags saved', { add: added.join(','), remove: removed.join(',') });
			}}
		>
			<div class="-mx-2.5 grid">
				{#each choices as { id, name, color, on } (id)}
					<button
						class="menu-link hover:bg-muted"
						type="button"
						role="checkbox"
						aria-checked={on}
						onclick={() => (changes = { ...changes, [id]: on !== true })}
					>
						<span class="checkbox m-0" data-state={on ? 'checked' : 'unchecked'}>
							{#if on === 'mixed'}
								<Minus class="size-4" strokeWidth={3} />
							{:else if on}
								<Check class="size-4" strokeWidth={3} />
							{/if}
						</span>
						<span class="tag text-sm" style:--tag="var(--color-tag-{color})">
							<span class="truncate">{name}</span>
						</span>
					</button>
				{/each}
			</div>
			<button class="button disabled:cursor-default" disabled={added.length + removed.length === 0}>
				Save tags
			</button>
		</form>
	{:else}
		<div class="grid gap-3">
			<p>There are no tags yet.</p>
			<a class="button quiet" href={resolve('/o/[org]/tags', { org })}>Go to Tags</a>
		</div>
	{/if}
</Drawer>

<ConfirmDialog
	title="Delete {noun}"
	onconfirm={() => void change('delete', `${count} deleted`)}
	bind:open={deleting}
>
	This deletes <strong>{links.length === 1 ? 'the selected link' : `${links.length} links`}</strong>
	and {links.length === 1 ? 'its' : 'their'} click history.
	{#if elsewhere > 0}
		{links.length === 1 ? 'It isn’t' : `This includes ${elsewhere} not`} shown on this page.
	{/if}
</ConfirmDialog>

<style>
	.selection-bar {
		right: max(1rem, var(--safe-right));
		bottom: max(1rem, var(--safe-bottom));
		left: max(1rem, var(--safe-left));
	}

	/* In the middle of the page, next to the sidebar. */
	@media (width >= 60rem) {
		.selection-bar {
			left: calc(15rem + var(--safe-left));
		}
	}

	@media (prefers-reduced-motion: no-preference) {
		.bar {
			transition:
				translate var(--motion),
				opacity var(--motion);
		}

		@starting-style {
			.bar {
				translate: 0 1rem;
				opacity: 0;
			}
		}
	}
</style>
