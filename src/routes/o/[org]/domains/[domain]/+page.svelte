<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import RadioGroup from '#lib/components/RadioGroup.svelte';
	import type { PageProps } from './$types';
	import DomainSetup from './DomainSetup.svelte';

	let { data, form }: PageProps = $props();

	let mode = $state(untrack(() => data.notFound.mode));
	let html = $state(untrack(() => data.notFound.html));
	let url = $state(untrack(() => data.notFound.url));
	let saved = $state(false);
</script>

<svelte:head>
	<title>{data.hostname} · bub</title>
</svelte:head>

<div class="title"><h1>{data.hostname}</h1></div>

{#if data.setup}
	<div class="mb-12">
		<DomainSetup {...data.setup} verified={data.verified} message={form?.message} />
	</div>
{/if}

{#if data.verified}
	<form
		class="form max-w-xl"
		method="post"
		action="?/save"
		{@attach enhance(() => {
			saved = false;
			return async ({ result, update }) => {
				await update({ reset: false });
				saved = result.type === 'success';
			};
		})}
	>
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
		<p class="error" role="alert">{form?.message ?? ''}</p>
		<div class="flex items-center gap-4">
			<button class="button">Save</button>
			<span role="status">{saved ? 'Saved' : ''}</span>
		</div>
	</form>
{/if}

<div class="mt-12">
	<ConfirmDialog title="Delete domain" action="?/delete">
		{#snippet trigger(props)}
			<button {...props} class="text-button error">Delete domain</button>
		{/snippet}
		This deletes <strong>{data.hostname}</strong> with all its links and click history.
	</ConfirmDialog>
</div>
