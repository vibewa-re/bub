<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Checkbox from '#lib/components/Checkbox.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import OrganizationIcon from '#lib/components/OrganizationIcon.svelte';
	import PictureForm from '#lib/components/PictureForm.svelte';
	import { needsLogin, saving } from '#lib/saving.ts';
	import { MAX_SLUG_LENGTH } from '#lib/slug.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const id = $props.id();

	// The button stands out once there is something to save.
	let name = $state(untrack(() => data.org.name));
	let slug = $state(untrack(() => data.org.slug));
	let showBranding = $state(untrack(() => data.showBranding));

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

<form
	class="form apart max-w-xl"
	method="post"
	action="?/slug"
	{@attach enhance(() => async ({ result, update }) => {
		const old = data.org.slug;
		// Leads to this page under the new slug.
		await update({ reset: false, navigate: false });
		if (result.type !== 'redirect' || needsLogin(result)) return;
		slug = data.org.slug;
		if (slug !== old) toast('Organization slug changed');
	})}
>
	<div class="grid gap-1">
		<label class="font-medium" for="{id}-slug">Organization slug</label>
		<div
			class="flex min-h-10 items-center rounded-lg border border-field-line bg-field px-3 focus-within-ring pointer-coarse:min-h-11"
		>
			<span class="max-w-1/2 flex-none truncate text-faded">{page.url.host}/o/</span>
			<input
				class="w-full min-w-0 py-2 outline-none"
				id="{id}-slug"
				name="slug"
				bind:value={slug}
				maxlength={MAX_SLUG_LENGTH}
				autocapitalize="none"
				autocomplete="off"
				spellcheck="false"
				aria-describedby="{id}-hint {id}-error"
				required
			/>
		</div>
		<small id="{id}-hint" class="hint">
			Bookmarks with the old slug stop working, and another organization can take it. Short links
			stay the same.
		</small>
	</div>
	<p class="error" id="{id}-error" role="alert">{form?.slugMessage ?? ''}</p>
	<button class={['button', slug === data.org.slug && 'quiet']}>Save slug</button>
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
	action="?/customization"
	{@attach saving('Customization saved')}
>
	<h2>Customization</h2>
	<Checkbox name="showBranding" bind:checked={showBranding}>
		Show branding in pages
		<small class="hint block">
			Visitors see the organization's name and icon where a link asks for a password
		</small>
	</Checkbox>
	<button class={['button', showBranding === data.showBranding && 'quiet']}>
		Save customization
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
