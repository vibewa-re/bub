<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Select } from 'bits-ui';
	import type { Tag } from '#lib/labels.ts';

	let {
		tags,
		value = $bindable()
	}: {
		/** What to choose from. */
		tags: Tag[];
		/** The ids of those that are chosen. */
		value: string[];
	} = $props();

	let chosen = $derived(tags.filter(({ id }) => value.includes(id)));
</script>

<!-- Always sent, because a form that doesn't mention tags leaves them as they are. -->
<input type="hidden" name="tags" value={chosen.map(({ id }) => id).join(',')} />
<Select.Root type="multiple" bind:value={() => value, (ids) => (value = ids)}>
	<Select.Trigger
		class="input flex items-center justify-between gap-2 text-left"
		aria-label="Tags: {chosen.map(({ name }) => name).join(', ') || 'none'}"
	>
		<span class="flex min-w-0 flex-wrap gap-1">
			{#each chosen as { id, name, color } (id)}
				<span class="tag" style:--tag="var(--color-tag-{color})">
					<span class="truncate">{name}</span>
				</span>
			{:else}
				<span class="text-faded">None</span>
			{/each}
		</span>
		<ChevronDown class="size-5 flex-none text-faded" />
	</Select.Trigger>
	<Select.Portal>
		<Select.Content
			class="menu max-h-[min(20rem,var(--bits-select-content-available-height))] w-(--bits-select-anchor-width) overflow-y-auto"
			sideOffset={4}
			collisionPadding={8}
		>
			{#each tags as { id, name, color } (id)}
				<Select.Item class="menu-link cursor-pointer" value={id} label={name}>
					{#snippet children({ selected })}
						<span
							class="mx-1 size-3 flex-none rounded-full"
							style:background="var(--color-tag-{color})"
						></span>
						<span class="truncate">{name}</span>
						{#if selected}<Check class="ml-auto" />{/if}
					{/snippet}
				</Select.Item>
			{/each}
		</Select.Content>
	</Select.Portal>
</Select.Root>
