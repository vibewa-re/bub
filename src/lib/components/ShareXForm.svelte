<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import Select from '#lib/components/Select.svelte';
	import TagSelect from '#lib/components/TagSelect.svelte';
	import { isWholeKey } from '#lib/api/keys.ts';
	import { SHAREX_EXTENSION, shareXConfig } from '#lib/api/sharex.ts';
	import { NO_FOLDER, NO_FOLDER_NAME, type Folder, type Tag } from '#lib/labels.ts';
	import { toast } from '#lib/toasts.svelte.ts';

	let {
		key,
		prefix,
		domains,
		folders,
		tags,
		ondone
	}: {
		/** The key itself, or null to ask for it, because bub only knows it right after creating it. */
		key: string | null;
		/** How the key starts. */
		prefix: string;
		/** The domains to choose from, at least one. */
		domains: { id: string; hostname: string }[];
		folders: Folder[];
		tags: Tag[];
		/** Runs once the download starts. */
		ondone: () => void;
	} = $props();

	const id = $props.id();

	let typed = $state('');
	let problem = $state('');
	let domainId = $state(untrack(() => domains[0].id));
	let folder = $state(NO_FOLDER);
	let tagIds = $state<string[]>([]);

	function download(event: SubmitEvent) {
		event.preventDefault();
		const whole = key ?? typed.trim();
		if (!isWholeKey(whole, prefix)) {
			problem = `Enter the whole key that starts with ${prefix}.`;
			return;
		}
		const domain = domains.find(({ id }) => id === domainId) ?? domains[0];
		const config = shareXConfig({
			origin: page.url.origin,
			key: whole,
			domain,
			folderId: folder === NO_FOLDER ? null : folder,
			tagIds
		});
		const url = URL.createObjectURL(new Blob([config], { type: 'application/octet-stream' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = `bub-${domain.hostname}${SHAREX_EXTENSION}`;
		link.click();
		// Some browsers only start reading it after the click.
		setTimeout(() => URL.revokeObjectURL(url), 10_000);
		toast('Config downloaded. Open it to add bub to ShareX.');
		ondone();
	}
</script>

<form class="form" onsubmit={download}>
	<p>Choose where the links that ShareX shortens go, then open the downloaded file.</p>
	{#if key === null}
		<div class="grid gap-1">
			<label class="field">
				API key
				<input
					placeholder="{prefix}…"
					bind:value={typed}
					oninput={() => (problem = '')}
					autocapitalize="none"
					autocomplete="off"
					spellcheck="false"
					aria-describedby="{id}-hint"
					required
				/>
			</label>
			<small id="{id}-hint" class="text-faded">
				bub doesn't keep your keys, so paste it here. It doesn't leave your browser
			</small>
		</div>
	{/if}
	<div class="field">
		Domain
		<Select
			name="domain"
			label="Domain"
			bind:value={domainId}
			options={domains.map(({ id, hostname }) => ({ value: id, label: hostname }))}
		/>
	</div>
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
	<small class="text-faded">The file contains your key, so don't share it</small>
	<p class="error" role="alert">{problem}</p>
	<button class="button"><Download />Download config</button>
</form>
