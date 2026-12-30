<script lang="ts">
	import { untrack } from 'svelte';
	import Checkbox from '#lib/components/Checkbox.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import OrganizationIcon from '#lib/components/OrganizationIcon.svelte';
	import PictureForm from '#lib/components/PictureForm.svelte';
	import { saving } from '#lib/saving.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// The button stands out once there is something to save.
	let name = $state(untrack(() => data.org.name));
	let showOnPasswordPage = $state(untrack(() => data.showOnPasswordPage));

	const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;
</script>

<svelte:head>
	<title>General · bub</title>
</svelte:head>

<div class="title"><h1>General</h1></div>

<form
	class="form max-w-xl"
	method="post"
	action="?/rename"
	{@attach saving('Organization renamed', () => (name = data.org.name))}
>
	<label class="field">
		Name
		<input name="name" bind:value={name} autocomplete="organization" maxlength="100" required />
	</label>
	<p class="error" role="alert">{form?.message ?? ''}</p>
	<button class={['button', name === data.org.name && 'quiet']}>Save name</button>
</form>

<PictureForm title="Icon" noun="icon" picture={data.picture} message={form?.pictureMessage}>
	{#snippet preview(src)}
		<OrganizationIcon
			class="size-16 text-3xl"
			name={data.org.name}
			src={src ?? data.picture?.src}
		/>
	{/snippet}
</PictureForm>

<form
	class="form apart max-w-xl"
	method="post"
	action="?/passwordPage"
	{@attach saving('Password page saved')}
>
	<h2>Password page</h2>
	<Checkbox name="showOnPasswordPage" bind:checked={showOnPasswordPage}>
		Show the organization's name and icon
		<small class="block text-faded">
			Everyone who opens a link with a password sees them, before entering it
		</small>
	</Checkbox>
	<button class={['button', showOnPasswordPage === data.showOnPasswordPage && 'quiet']}>
		Save password page
	</button>
</form>

<div class="apart">
	<ConfirmDialog title="Delete organization" action="?/delete" done="Organization deleted">
		{#snippet trigger(props)}
			<button {...props} class="text-button error">Delete organization</button>
		{/snippet}
		This deletes <strong>{data.org.name}</strong> with {counted(data.domains, 'domain')},
		{counted(data.links, 'link')} and all click history. Its short links stop working immediately, and
		its members and pending invitations are removed. This can't be undone.
	</ConfirmDialog>
</div>
