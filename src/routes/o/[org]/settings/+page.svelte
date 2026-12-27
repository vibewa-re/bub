<script lang="ts">
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import { saving } from '#lib/saving.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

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
	{@attach saving('Organization renamed')}
>
	<label class="field">
		Name
		<input name="name" value={data.org.name} autocomplete="organization" maxlength="100" required />
	</label>
	<p class="error" role="alert">{form?.message ?? ''}</p>
	<button class="button">Save</button>
</form>

<div class="mt-12">
	<ConfirmDialog title="Delete organization" action="?/delete" done="Organization deleted">
		{#snippet trigger(props)}
			<button {...props} class="text-button error">Delete organization</button>
		{/snippet}
		This deletes <strong>{data.org.name}</strong> with {counted(data.domains, 'domain')},
		{counted(data.links, 'link')} and all click history. Its short links stop working immediately, and
		its members and pending invitations are removed. This can't be undone.
	</ConfirmDialog>
</div>
