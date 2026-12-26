<script lang="ts">
	import type { Component } from 'svelte';

	let { icon: Icon, count, label }: { icon: Component; count: number; label: string } = $props();
</script>

<!-- The icon stands for the word, which is still there for screen readers and on hover. -->
<span class={['badge', count === 0 && 'text-faded']} title="{count} {label}">
	<Icon />
	{count}
	<span class="sr-only">{label}</span>
</span>
