<script lang="ts">
	let { value, label }: { value: string; label: string } = $props();

	let input: HTMLInputElement;
	let copied = $state(false);

	async function copy() {
		input.select();
		// The clipboard API only exists on HTTPS and localhost; the selection stays either way.
		if (!navigator.clipboard) return;
		await navigator.clipboard.writeText(value);
		copied = true;
	}
</script>

<div>
	<input
		class="input"
		bind:this={input}
		{value}
		aria-label={label}
		readonly
		onfocus={() => input.select()}
	/>
	<button class="text-button" type="button" onclick={copy}>{copied ? 'Copied' : 'Copy'}</button>
</div>

<style>
	div {
		display: flex;
		gap: 1rem;
		align-items: center;
		width: 100%;
	}
</style>
