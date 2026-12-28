<script lang="ts" generics="Value extends string">
	import { RadioGroup } from 'bits-ui';

	let {
		legend,
		name,
		options,
		value = $bindable()
	}: {
		legend: string;
		name: string;
		options: { value: Value; label: string }[];
		value: Value;
	} = $props();

	const id = $props.id();
</script>

<div class="grid gap-1.5">
	<h2 id="{id}-legend">{legend}</h2>
	<RadioGroup.Root
		class="grid gap-0.5"
		aria-labelledby="{id}-legend"
		{name}
		bind:value={() => value, (chosen) => (value = chosen)}
	>
		{#each options as option (option.value)}
			<label class="choice">
				<RadioGroup.Item class="radio" value={option.value} />
				{option.label}
			</label>
		{/each}
	</RadioGroup.Root>
</div>
