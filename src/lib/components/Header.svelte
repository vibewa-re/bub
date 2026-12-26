<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Snippet } from 'svelte';

	let { children }: { children?: Snippet } = $props();
</script>

<header class="flex items-center justify-between gap-6">
	<a class="wordmark text-4xl leading-none" href={resolve('/')}> bub </a>
	{@render children?.()}
</header>
