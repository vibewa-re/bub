<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import type { Snippet } from 'svelte';
	import { Checkbox } from 'bits-ui';

	let {
		name,
		checked = $bindable(false),
		children: label
	}: { name: string; checked?: boolean; children: Snippet } = $props();
</script>

<label class="choice">
	<Checkbox.Root class="checkbox" {name} bind:checked>
		{#snippet children({ checked })}
			{#if checked}<Check class="size-4" strokeWidth={3} />{/if}
		{/snippet}
	</Checkbox.Root>
	<span>{@render label()}</span>
</label>
