<script lang="ts">
	import { RadioGroup } from 'bits-ui';
	import { shapes, type Shape } from '#lib/qr-code.ts';

	let {
		label,
		size,
		draw,
		value = $bindable()
	}: {
		label: string;
		/** The width of what `draw` returns. */
		size: number;
		/** Draws an example of a shape, as an SVG path. */
		draw: (shape: Shape) => string;
		value: Shape;
	} = $props();

	const id = $props.id();
	const names = { square: 'Square', rounded: 'Rounded', round: 'Round' };
</script>

<div class="grid gap-1">
	<span id="{id}-label" class="font-medium">{label}</span>
	<RadioGroup.Root
		class="flex flex-wrap gap-2.5"
		aria-labelledby="{id}-label"
		bind:value={() => value as string, (chosen) => (value = chosen as Shape)}
	>
		{#each shapes as shape (shape)}
			<RadioGroup.Item
				class="grid size-11 place-items-center rounded-lg border border-field-line bg-field hover:bg-white/10 data-[state=checked]:border-blue-bright data-[state=checked]:ring-1 data-[state=checked]:ring-blue-bright"
				value={shape}
				aria-label={names[shape]}
				title={names[shape]}
			>
				<svg class="size-6" viewBox="0 0 {size} {size}" aria-hidden="true">
					<path d={draw(shape)} fill="currentColor" fill-rule="evenodd" />
				</svg>
			</RadioGroup.Item>
		{/each}
	</RadioGroup.Root>
</div>
