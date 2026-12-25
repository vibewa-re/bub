<script lang="ts">
	import { onMount } from 'svelte';

	let { value, label }: { value: string; label: string } = $props();

	// The clipboard API only exists on HTTPS and localhost.
	let available = $state(true);
	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	onMount(() => {
		available = 'clipboard' in navigator;
		return () => clearTimeout(timer);
	});

	async function copy() {
		await navigator.clipboard.writeText(value);
		copied = true;
		clearTimeout(timer);
		timer = setTimeout(() => (copied = false), 2000);
	}
</script>

{#if available}
	<button
		class="text-button"
		type="button"
		aria-label="{copied ? 'Copied' : 'Copy'} {label}"
		onclick={copy}
	>
		{copied ? 'Copied' : 'Copy'}
	</button>
{/if}

<style>
	button {
		min-width: 3.4em;
		text-align: left;
	}
</style>
