<script lang="ts">
	import Dices from '@lucide/svelte/icons/dices';
	import Lock from '@lucide/svelte/icons/lock';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import { tick, untrack } from 'svelte';
	import { AlertDialog } from 'bits-ui';
	import { applyAction, enhance } from '$app/forms';
	import LinkOptionsField from '#lib/components/LinkOptionsField.svelte';
	import Select from '#lib/components/Select.svelte';
	import TagSelect from '#lib/components/TagSelect.svelte';
	import { NO_FOLDER, NO_FOLDER_NAME, type Folder, type Tag } from '#lib/labels.ts';
	import type { LinkOptions } from '#lib/link-options.ts';
	import { needsLogin } from '#lib/saving.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import { completeUrl } from '#lib/web-url.ts';

	/** Without a domain, an alias is on the same one as the main path. */
	type Path = { domain?: string; path: string };
	type Values = {
		destination: string;
		paths: Path[];
		domain?: string;
		folderId?: string | null;
		tagIds?: string[];
	} & Partial<LinkOptions>;

	let {
		action,
		submit,
		domains,
		folders,
		tags,
		hostname,
		initial = { destination: '', paths: [] },
		message,
		onsaved
	}: {
		action?: string;
		submit: string;
		/** The domains to choose from. */
		domains: { id: string; hostname: string }[];
		folders: Folder[];
		tags: Tag[];
		/** The domain of an existing link. Its address is locked until someone accepts the risk. */
		hostname?: string;
		initial?: Values;
		message?: string;
		/** Runs once the link is saved, with its main address. */
		onsaved: (link: { hostname: string; path: string }) => void | Promise<void>;
	} = $props();

	const id = $props.id();

	// Copied once, so reloading the page's data doesn't undo what someone is typing.
	let destination = $state(untrack(() => initial.destination));
	let paths = $state(
		untrack(() =>
			initial.paths.length > 0 ? initial.paths.map((path) => ({ ...path })) : [{ path: '' }]
		)
	);
	let domain = $state(untrack(() => initial.domain || domains[0]?.id || ''));
	let folder = $state(untrack(() => initial.folderId || NO_FOLDER));
	let tagIds = $state(untrack(() => initial.tagIds ?? []));
	/** Whether the main address is protected from being changed by accident. */
	let locked = $state(untrack(() => hostname !== undefined));
	let unlocking = $state(false);
	let pathInput = $state<HTMLInputElement>();
	let pending = $state(false);
	let problem = $derived(message);

	/** The main address that the link had when the form opened. */
	const address = untrack(() => `${hostname}/${paths[0].path.replace(/^\/+/, '')}`);

	function addAlias() {
		// On an existing link it stays where it is, so it can keep the old address when the link moves.
		paths.push(hostname === undefined ? { path: '' } : { domain, path: '' });
	}

	/** 32 characters that are hard to mix up. */
	const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
	function randomPath() {
		const bytes = crypto.getRandomValues(new Uint8Array(6));
		paths[0].path = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
	}
</script>

<form
	class="form"
	method="post"
	{action}
	{@attach enhance(() => {
		pending = true;
		problem = undefined;
		return async ({ result }) => {
			pending = false;
			if (result.type === 'failure') {
				const { message } = (result.data ?? {}) as { message?: string };
				problem = message ?? 'Something went wrong. Try again.';
			} else if (result.type === 'error') {
				// Stays open, so that nothing typed is lost.
				toast("The link couldn't be saved. Try again.", { tone: 'error' });
			} else if (needsLogin(result)) {
				await applyAction(result);
			} else {
				await onsaved({
					hostname: domains.find((option) => option.id === domain)?.hostname ?? '',
					path: paths[0].path.trim().replace(/^\/+|\/+$/g, '')
				});
			}
		};
	})}
>
	<label class="field">
		Destination
		<input
			type="url"
			name="destination"
			placeholder="https://example.com/page"
			bind:value={destination}
			onchange={() => (destination = completeUrl(destination))}
			required
		/>
	</label>

	<div class="grid gap-1">
		<div class="flex items-center justify-between font-medium">
			<label for="{id}-path">Short link</label>
			{#if !locked}
				<button
					class="text-button text-sm text-faded hover:text-ink"
					type="button"
					onclick={randomPath}
				>
					<Dices />Random
				</button>
			{/if}
		</div>
		<!-- The domain always gets the same share, however long it is and whether it is locked. -->
		{#if locked}
			<input type="hidden" name="domain" value={domain} />
			<input type="hidden" name="path" value={paths[0].path} />
			<button
				id="{id}-path"
				class="joined text-left text-faded hover:bg-white/5"
				type="button"
				aria-label="Short link: {address}, locked"
				aria-haspopup="dialog"
				onclick={() => (unlocking = true)}
			>
				<span class="part content-center truncate" title={hostname}>{hostname}</span>
				<span class="part flex items-center justify-between gap-2">
					<span class="truncate">{paths[0].path}</span>
					<Lock class="size-4 flex-none" />
				</span>
			</button>
		{:else}
			<div class="joined">
				<Select
					class="part flex items-center justify-between gap-2 text-left"
					name="domain"
					label="Domain"
					bind:value={domain}
					options={domains.map(({ id, hostname }) => ({ value: id, label: hostname }))}
				/>
				<input
					id="{id}-path"
					class="part"
					name="path"
					placeholder="launch"
					bind:this={pathInput}
					bind:value={paths[0].path}
					autocapitalize="none"
					autocomplete="off"
					spellcheck="false"
					aria-describedby="{id}-hint"
					required
				/>
			</div>
			<small id="{id}-hint" class="text-faded">Use / for the domain itself</small>
		{/if}
	</div>

	<div class="grid gap-1.5" role="group" aria-labelledby="{id}-aliases">
		<div class="flex items-center justify-between font-medium">
			<span id="{id}-aliases">Aliases</span>
			<button
				class="text-button text-sm text-faded hover:text-ink"
				type="button"
				onclick={addAlias}
			>
				<Plus />Add alias
			</button>
		</div>
		{#each paths.slice(1) as alias, index (alias)}
			<div class="flex items-center gap-1.5">
				<div class="joined flex-1">
					<Select
						class="part flex items-center justify-between gap-2 text-left"
						name="aliasDomain"
						label="Domain of alias {index + 1}"
						bind:value={() => alias.domain ?? domain, (chosen) => (alias.domain = chosen)}
						options={domains.map(({ id, hostname }) => ({ value: id, label: hostname }))}
					/>
					<input
						class="part"
						name="path"
						aria-label="Alias {index + 1}"
						bind:value={alias.path}
						autocapitalize="none"
						autocomplete="off"
						spellcheck="false"
					/>
				</div>
				<button
					class="icon"
					type="button"
					aria-label="Remove alias {index + 1}"
					onclick={() => paths.splice(index + 1, 1)}
				>
					<X class="size-5" />
				</button>
			</div>
		{/each}
	</div>

	<!-- Without any, there is nothing to choose. Both have a page of their own to create them. -->
	{#if folders.length > 0}
		<div class="field">
			Folder
			<Select
				name="folder"
				label="Folder"
				bind:value={folder}
				options={[
					{ value: NO_FOLDER, label: NO_FOLDER_NAME },
					...folders.map(({ id, name }) => ({ value: id, label: name }))
				]}
			/>
		</div>
	{/if}
	{#if tags.length > 0}
		<div class="field">
			Tags
			<TagSelect {tags} bind:value={tagIds} />
		</div>
	{/if}

	<LinkOptionsField {initial} />
	<p class="error" role="alert">{problem ?? ''}</p>
	<button class="button" disabled={pending}>{submit}</button>
</form>

<AlertDialog.Root bind:open={unlocking}>
	<AlertDialog.Portal>
		<AlertDialog.Overlay class="overlay" />
		<AlertDialog.Content
			class="dialog"
			onCloseAutoFocus={(event) => {
				// The button that opened this is gone once the address is unlocked.
				if (locked) return;
				event.preventDefault();
				void tick().then(() => pathInput?.focus());
			}}
		>
			<AlertDialog.Title>
				{#snippet child({ props })}<h2 {...props}>Change the short link?</h2>{/snippet}
			</AlertDialog.Title>
			<AlertDialog.Description class="wrap-anywhere">
				Old links may break. Wherever <strong>{address}</strong> was already shared, it stops working
				once you change it, unless you add it as an alias.
			</AlertDialog.Description>
			<div class="flex flex-wrap gap-2.5">
				<AlertDialog.Cancel class="button quiet" type="button">Cancel</AlertDialog.Cancel>
				<button
					class="button"
					type="button"
					onclick={() => {
						locked = false;
						unlocking = false;
					}}
				>
					I understand
				</button>
			</div>
		</AlertDialog.Content>
	</AlertDialog.Portal>
</AlertDialog.Root>
