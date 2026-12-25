<script lang="ts">
	import CopyButton from '#lib/components/CopyButton.svelte';

	let { value, label, muted = false }: { value: string; label: string; muted?: boolean } = $props();
</script>

<div>
	<input
		class={['input', { muted }]}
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

	.muted {
		border-color: var(--line);
		color: var(--faded);
		background: var(--muted);
	}
</style>
