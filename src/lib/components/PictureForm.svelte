<script lang="ts">
	import Upload from '@lucide/svelte/icons/upload';
	import { onDestroy, untrack, type Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { shrinkPicture } from '#lib/shrink-picture.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import { completeUrl } from '#lib/web-url.ts';

	let {
		title,
		noun,
		picture,
		message = '',
		preview
	}: {
		title: string;
		/** What the picture is called in buttons. */
		noun: string;
		/** The one that was chosen, if any. Its address is empty when it was uploaded. */
		picture: { src: string; url: string } | null;
		message?: string;
		/** Shows the picture that is about to be saved, or the current one without an address. */
		preview: Snippet<[src: string | undefined]>;
	} = $props();

	const id = $props.id();
	let url = $state(untrack(() => picture?.url ?? ''));
	let files = $state<FileList>();
	let chosen = $state<string>();
	let unreadable = $state(false);
	/** Downloading a picture can take a few seconds. */
	let busy = $state(false);

	function show(file: File | undefined) {
		if (chosen) URL.revokeObjectURL(chosen);
		chosen = file && URL.createObjectURL(file);
		unreadable = false;
	}

	function clearFile() {
		files = new DataTransfer().files;
		show(undefined);
	}

	onDestroy(() => {
		if (chosen) URL.revokeObjectURL(chosen);
	});

	const save = enhance(async ({ action, formData, cancel }) => {
		const removes = action.search === '?/removePicture';
		const file = files?.[0];
		unreadable = false;
		if (removes) {
			formData.delete('file');
		} else if (file) {
			try {
				formData.set('file', await shrinkPicture(file), 'picture');
			} catch {
				unreadable = true;
				cancel();
				return;
			}
		}
		busy = true;
		return async ({ result, update }) => {
			busy = false;
			await update({ reset: false, navigate: false });
			if (result.type !== 'success') return;
			clearFile();
			url = picture?.url ?? '';
			toast(`${title} ${removes ? 'removed' : 'saved'}`);
		};
	});
</script>

<form
	class="form mt-8 max-w-xl"
	method="post"
	action="?/picture"
	enctype="multipart/form-data"
	{@attach save}
>
	<h2>{title}</h2>
	<div class="flex items-center gap-4">
		{@render preview(chosen)}
		<!-- The input itself is hidden, so its label has to show that it has the focus. -->
		<label
			class="button quiet cursor-pointer has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-blue-bright"
		>
			<Upload />
			Upload {noun}
			<input
				class="sr-only"
				type="file"
				name="file"
				accept="image/*"
				bind:files
				onchange={() => {
					show(files?.[0]);
					if (files?.[0]) url = '';
				}}
				aria-describedby="{id}-error"
			/>
		</label>
	</div>
	<label class="field">
		Or the address of a picture
		<input
			name="url"
			bind:value={url}
			oninput={clearFile}
			onchange={() => (url = completeUrl(url))}
			inputmode="url"
			autocapitalize="none"
			autocomplete="off"
			spellcheck="false"
			placeholder="https://example.com/picture.png"
			aria-describedby="{id}-hint"
		/>
		<small id="{id}-hint" class="text-faded">
			bub keeps a copy. If the picture there changes, save it again to get the new one.
		</small>
	</label>
	<p class="error" id="{id}-error" role="alert">
		{unreadable ? "Your browser can't open that file as a picture." : message}
	</p>
	<div class="flex flex-wrap items-center gap-4">
		<button
			class={['button', !chosen && (!url || url === picture?.url) && 'quiet']}
			disabled={busy}
		>
			Save {noun}
		</button>
		{#if picture}
			<button class="text-button" formaction="?/removePicture" disabled={busy}>
				Remove {noun}
			</button>
		{/if}
	</div>
</form>
