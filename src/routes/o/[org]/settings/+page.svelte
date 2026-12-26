<script lang="ts">
	import { enhance } from '$app/forms';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let saved = $state(false);

	const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;
</script>

<svelte:head>
	<title>Settings · bub</title>
</svelte:head>

<div class="title"><h1>Settings</h1></div>

<form
	class="form max-w-xl"
	method="post"
	action="?/rename"
	{@attach enhance(() => {
		saved = false;
		return async ({ result, update }) => {
			await update({ reset: false });
			saved = result.type === 'success';
		};
	})}
>
	<label class="field">
		Name
		<input name="name" value={data.org.name} autocomplete="organization" maxlength="100" required />
	</label>
	<p class="error" role="alert">{form?.message ?? ''}</p>
	<div class="flex items-center gap-4">
		<button class="button">Save</button>
		<span role="status">{saved ? 'Saved' : ''}</span>
	</div>
</form>

<div class="mt-12">
	<ConfirmDialog title="Delete organization" action="?/delete">
		{#snippet trigger(props)}
			<button {...props} class="text-button error">Delete organization</button>
		{/snippet}
		This deletes <strong>{data.org.name}</strong> with {counted(data.domains, 'domain')},
		{counted(data.links, 'link')} and all click history. Its short links stop working immediately, and
		its members and pending invitations are removed. This can't be undone.
	</ConfirmDialog>
</div>
