<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import { untrack, type Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import Checkbox from '#lib/components/Checkbox.svelte';

	let {
		action,
		submit,
		message,
		initial,
		before
	}: {
		action?: string;
		submit: string;
		message?: string;
		initial: { destination: string; indexable: boolean; paths: string[] };
		before?: Snippet;
	} = $props();

	// Copied once, so reloading the page's data doesn't undo what someone is typing.
	let destination = $state(untrack(() => initial.destination));
	let indexable = $state(untrack(() => initial.indexable));
	let paths = $state(untrack(() => (initial.paths.length > 0 ? [...initial.paths] : [''])));
	let pending = $state(false);
	let saved = $state(false);
</script>

<form
	class="form max-w-xl"
	method="post"
	{action}
	{@attach enhance(() => {
		pending = true;
		saved = false;
		return async ({ result, update }) => {
			await update({ reset: false });
			pending = false;
			saved = result.type === 'success';
			if (saved) {
				({ destination, indexable } = initial);
				paths = [...initial.paths];
			}
		};
	})}
>
	<label class="field">
		Destination
		<input type="url" name="destination" bind:value={destination} required />
	</label>
	{@render before?.()}
	<label class="field">
		Path
		<input
			name="path"
			bind:value={paths[0]}
			autocapitalize="none"
			autocomplete="off"
			spellcheck="false"
			required
		/>
		<small>Use / for the domain itself</small>
	</label>
	<fieldset class="grid min-w-0 gap-2.5">
		<legend class="pb-1.5 font-medium">Aliases</legend>
		{#each paths.slice(1), index}
			<div class="flex items-center gap-4">
				<input
					class="input"
					name="path"
					aria-label="Alias {index + 1}"
					bind:value={paths[index + 1]}
					autocapitalize="none"
					autocomplete="off"
					spellcheck="false"
				/>
				<button class="text-button" type="button" onclick={() => paths.splice(index + 1, 1)}>
					Remove
				</button>
			</div>
		{/each}
		<button class="text-button" type="button" onclick={() => paths.push('')}>
			<Plus />Add alias
		</button>
	</fieldset>
	<Checkbox name="indexable" bind:checked={indexable}>Let search engines index this link</Checkbox>
	<p class="error" role="alert">{message ?? ''}</p>
	<div class="flex items-center gap-4">
		<button class="button" disabled={pending}>{submit}</button>
		<span role="status">{saved ? 'Saved' : ''}</span>
	</div>
</form>
