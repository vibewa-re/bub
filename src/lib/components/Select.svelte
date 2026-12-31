<script lang="ts" generics="Value extends string">
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Select } from 'bits-ui';

	let {
		name,
		options,
		value = $bindable(),
		label,
		onValueChange,
		class: look = 'input flex items-center justify-between gap-2 text-left'
	}: {
		name: string;
		/** A `logo` is a path in a box of 24 by 24, as in `logos.ts`. */
		options: { value: Value; label: string; logo?: string }[];
		value: Value;
		/** Only needed outside a `<label>`. */
		label?: string;
		onValueChange?: () => void;
		/** Replaces the look of a field, where it is a part of something else. */
		class?: string;
	} = $props();

	let chosen = $derived(options.find((option) => option.value === value));
	let selected = $derived(chosen?.label);
</script>

{#snippet logo(path: string)}
	<svg class="size-5 flex-none fill-current" viewBox="0 0 24 24" aria-hidden="true">
		<path d={path} />
	</svg>
{/snippet}

<Select.Root
	type="single"
	{name}
	items={options}
	bind:value={() => value, (chosen) => (value = chosen)}
	{onValueChange}
>
	<Select.Trigger class={look} aria-label={label && `${label}: ${selected}`}>
		{#if chosen?.logo}{@render logo(chosen.logo)}{/if}
		<span class="mr-auto truncate">{selected}</span>
		<ChevronDown class="size-5 flex-none text-faded" />
	</Select.Trigger>
	<Select.Portal>
		<Select.Content
			class="menu max-h-(--bits-select-content-available-height) min-w-(--bits-select-anchor-width) overflow-y-auto"
			sideOffset={4}
			collisionPadding={8}
		>
			{#each options as option (option.value)}
				<Select.Item class="menu-link cursor-pointer" value={option.value} label={option.label}>
					{#snippet children({ selected })}
						{#if option.logo}{@render logo(option.logo)}{/if}
						<span class="truncate">{option.label}</span>
						{#if selected}<Check class="ml-auto" />{/if}
					{/snippet}
				</Select.Item>
			{/each}
		</Select.Content>
	</Select.Portal>
</Select.Root>
