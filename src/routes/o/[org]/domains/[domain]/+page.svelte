<script lang="ts">
	import { untrack } from 'svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import MirrorSelect from '#lib/components/MirrorSelect.svelte';
	import RadioGroup from '#lib/components/RadioGroup.svelte';
	import { saving } from '#lib/saving.ts';
	import type { PageProps } from './$types';
	import DomainSetup from './DomainSetup.svelte';

	let { data, form }: PageProps = $props();

	let mirror = $state(untrack(() => data.mirrorOf ?? 'none'));
	let mode = $state(untrack(() => data.notFound.mode));
	let html = $state(untrack(() => data.notFound.html));
	let url = $state(untrack(() => data.notFound.url));
	// The button stands out once there is something to save.
	let changed = $derived(
		mirror !== (data.mirrorOf ?? 'none') ||
			(mirror === 'none' &&
				(mode !== data.notFound.mode ||
					(mode === 'html' && html !== data.notFound.html) ||
					(mode === 'cloak' && url !== data.notFound.url)))
	);
</script>

<svelte:head>
	<title>{data.hostname} · bub</title>
</svelte:head>

<div class="title"><h1>{data.hostname}</h1></div>

{#if data.setup}
	<div class="mb-6 sm:mb-8">
		<DomainSetup {...data.setup} verified={data.verified} message={form?.message} />
	</div>
{/if}

{#if data.verified}
	<form
		class="form max-w-xl"
		method="post"
		action="?/save"
		{@attach saving('Domain saved', () => ({ mode, html, url } = data.notFound))}
	>
		{#if data.mirrors.length > 0}
			<p class="wrap-anywhere text-faded">Mirrored by {data.mirrors.join(', ')}</p>
		{:else if !data.hasLinks && data.mirrorable.length > 0}
			<div class="field">
				Mirror
				<MirrorSelect domains={data.mirrorable} bind:value={mirror} />
			</div>
		{/if}
		{#if mirror === 'none'}
			<RadioGroup
				legend="When a link doesn't exist"
				name="mode"
				bind:value={mode}
				options={[
					{ value: 'default', label: 'Show the default page' },
					{ value: 'html', label: 'Show custom HTML' },
					{ value: 'cloak', label: 'Show another link, keeping this address' }
				]}
			/>
			{#if mode === 'html'}
				<label class="field">
					HTML
					<textarea
						class="resize-y font-mono text-base"
						name="html"
						rows="10"
						spellcheck="false"
						required
						bind:value={html}></textarea>
				</label>
			{:else if mode === 'cloak'}
				<label class="field">
					URL
					<input type="url" name="url" bind:value={url} required />
					<small>Sites that refuse to be embedded will show up blank</small>
				</label>
			{/if}
		{/if}
		<p class="error" role="alert">{form?.message ?? ''}</p>
		<button class={['button', !changed && 'quiet']}>Save</button>
	</form>
{/if}

<div class="apart">
	<ConfirmDialog title="Delete domain" action="?/delete" done="Domain deleted">
		{#snippet trigger(props)}
			<button {...props} class="text-button error">Delete domain</button>
		{/snippet}
		{#if data.mirrorOf}
			This deletes <strong>{data.hostname}</strong>. The links of the domain it mirrors stay.
		{:else}
			This deletes <strong>{data.hostname}</strong> with all its links and click history. Aliases on
			it stop working, even if their link is on another domain.
			{#if data.mirrors.length > 0}
				So does everything on {data.mirrors.join(', ')}, which then no longer mirrors anything.
			{/if}
		{/if}
	</ConfirmDialog>
</div>
