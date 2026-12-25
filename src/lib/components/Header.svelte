<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Snippet } from 'svelte';

	let { children }: { children?: Snippet } = $props();
</script>

<header>
	<a class="wordmark" href={resolve('/')}>bub</a>
	{@render children?.()}
</header>

<style>
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1.5rem;
	}

	.wordmark {
		font-size: 2.25rem;
		font-weight: 900;
		line-height: 1;
		letter-spacing: -0.03em;
		text-decoration: none;
	}
</style>
