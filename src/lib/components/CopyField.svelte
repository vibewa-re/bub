<script lang="ts">
	import CopyButton from '#lib/components/CopyButton.svelte';

	let { value, label }: { value: string; label: string } = $props();
</script>

<div>
	<input
		class="input"
		{value}
		aria-label={label}
		readonly
		onfocus={(event) => event.currentTarget.select()}
	/>
	<CopyButton {value} {label} />
</div>

<style>
	div {
		display: flex;
		gap: 1rem;
		align-items: center;
		width: 100%;
	}
</style>
