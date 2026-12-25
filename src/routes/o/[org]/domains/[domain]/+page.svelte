<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import CopyField from '#lib/components/CopyField.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let mode = $state(untrack(() => data.notFound.mode));
	let html = $state(untrack(() => data.notFound.html));
	let url = $state(untrack(() => data.notFound.url));
	let saved = $state(false);
	let checking = $state(false);
</script>

<svelte:head>
	<title>{data.hostname} · bub</title>
</svelte:head>

<div class="title"><h1>{data.hostname}</h1></div>

{#if data.record}
	<form
		class="form narrow"
		method="post"
		action="?/verify"
		{@attach enhance(() => {
			checking = true;
			return async ({ update }) => {
				await update();
				checking = false;
			};
		})}
	>
		<h2>Verify the domain</h2>
		<p>Add this TXT record to its DNS. The domain starts working once the record is found.</p>
		<div class="field">
			Name
			<CopyField value={data.record.name} label="Name of the record" />
		</div>
		<div class="field">
			Value
			<CopyField value={data.record.value} label="Value of the record" />
		</div>
		<p class="error" role="alert">{form?.message ?? ''}</p>
		<button class="button" disabled={checking}>{checking ? 'Checking…' : 'Check record'}</button>
	</form>
{:else}
	<form
		class="form narrow"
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
		<fieldset class="fieldset">
			<legend>When a link doesn't exist</legend>
			<label class="choice">
				<input type="radio" name="mode" value="default" bind:group={mode} />
				Show the default page
			</label>
			<label class="choice">
				<input type="radio" name="mode" value="html" bind:group={mode} />
				Show custom HTML
			</label>
			<label class="choice">
				<input type="radio" name="mode" value="cloak" bind:group={mode} />
				Show another link, keeping this address
			</label>
		</fieldset>
		{#if mode === 'html'}
			<label class="field">
				HTML
				<textarea name="html" rows="10" spellcheck="false" required bind:value={html}></textarea>
			</label>
		{:else if mode === 'cloak'}
			<label class="field">
				URL
				<input type="url" name="url" bind:value={url} required />
				<small>Sites that refuse to be embedded will show up blank</small>
			</label>
		{/if}
		<p class="error" role="alert">{form?.message ?? ''}</p>
		<div class="submit">
			<button class="button">Save</button>
			<span role="status">{saved ? 'Saved' : ''}</span>
		</div>
	</form>
{/if}

<form
	class="delete"
	method="post"
	action="?/delete"
	onsubmit={(event) => {
		if (!confirm(`Delete ${data.hostname} with all its links and click history?`)) {
			event.preventDefault();
		}
	}}
>
	<button class="text-button error">Delete domain</button>
</form>

<style>
	textarea {
		font-family: ui-monospace, monospace;
		font-size: 0.9rem;
		resize: vertical;
	}

	.submit {
		display: flex;
		gap: 1rem;
		align-items: center;
	}

	.delete {
		margin-top: 3rem;
	}
</style>
