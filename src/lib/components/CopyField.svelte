<script lang="ts">
	import CopyButton from '#lib/components/CopyButton.svelte';

	let { value, label, muted = false }: { value: string; label: string; muted?: boolean } = $props();
</script>

<div class="flex w-full items-center gap-3">
	<input
		class={['input', muted && 'border-line bg-muted text-faded']}
		{value}
		aria-label={label}
		readonly
		onfocus={(event) => event.currentTarget.select()}
	/>
	<CopyButton {value} {label} />
</div>
