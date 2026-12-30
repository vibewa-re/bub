<script lang="ts">
	import { untrack } from 'svelte';
	import { RadioGroup } from 'bits-ui';
	import { applyAction, enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { MAX_LABEL_LENGTH, tagColors, type TagColor } from '#lib/labels.ts';
	import { needsLogin } from '#lib/saving.ts';
	import { toast } from '#lib/toasts.svelte.ts';

	let {
		kind,
		id,
		name = '',
		color,
		onsaved
	}: {
		kind: 'folder' | 'tag';
		/** The one to change. A new one has none yet. */
		id?: string;
		name?: string;
		/** Only tags have one. */
		color?: TagColor;
		/** Runs once it is saved and the page shows it. */
		onsaved: () => void;
	} = $props();

	const field = $props.id();

	// Copied once, so reloading the page's data doesn't undo what someone chose.
	const typed = untrack(() => name);
	let chosen = $state(untrack(() => color));
	let pending = $state(false);
	let problem = $state('');
</script>

<form
	class="form"
	method="post"
	action="?/{id ? 'save' : 'add'}"
	{@attach enhance(() => {
		pending = true;
		problem = '';
		return async ({ result }) => {
			if (result.type === 'failure') {
				const { message } = (result.data ?? {}) as { message?: string };
				problem = message ?? 'Something went wrong. Try again.';
			} else if (result.type === 'error') {
				toast(`The ${kind} couldn't be saved. Try again.`, { tone: 'error' });
			} else if (needsLogin(result)) {
				await applyAction(result);
			} else {
				await refreshAll();
				onsaved();
			}
			pending = false;
		};
	})}
>
	{#if id}<input type="hidden" name="id" value={id} />{/if}
	<label class="field">
		Name
		<input
			name="name"
			value={typed}
			placeholder={kind === 'folder' ? 'Marketing' : 'Seasonal'}
			maxlength={MAX_LABEL_LENGTH}
			autocomplete="off"
			required
		/>
	</label>
	{#if chosen}
		<div class="grid gap-1.5">
			<span id="{field}-color" class="font-medium">Color</span>
			<RadioGroup.Root
				class="flex flex-wrap gap-2.5"
				name="color"
				aria-labelledby="{field}-color"
				bind:value={() => chosen as string, (value) => (chosen = value as TagColor)}
			>
				{#each tagColors as option (option)}
					<RadioGroup.Item
						class="tap size-8 rounded-full bg-(--tag) ring-offset-3 ring-offset-surface data-[state=checked]:ring-2 data-[state=checked]:ring-ink"
						style="--tag: var(--color-tag-{option})"
						value={option}
						aria-label={option}
						title={option}
					/>
				{/each}
			</RadioGroup.Root>
		</div>
	{/if}
	<p class="error" role="alert">{problem}</p>
	<button class="button" disabled={pending}>{id ? 'Save changes' : `Create ${kind}`}</button>
</form>
