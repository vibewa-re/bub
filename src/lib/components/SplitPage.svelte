<script lang="ts">
	import type { Snippet } from 'svelte';
	import Header from './Header.svelte';

	let { title, children }: { title: string; children: Snippet } = $props();
</script>

<svelte:head>
	<title>{title} · bub</title>
</svelte:head>

<div class="page">
	<Header />

	<main
		class="flex flex-1 flex-col gap-8 pt-12 nav:flex-row nav:items-end nav:justify-between nav:gap-16"
	>
		<h1
			class={[
				'leading-none font-semibold tracking-tight nav:flex-1',
				title.length > 8 ? 'text-5xl nav:text-[8vw]' : 'text-6xl nav:text-[13vw]'
			]}
		>
			{title}
		</h1>
		<div class="grid w-full max-w-md gap-5">{@render children()}</div>
	</main>
</div>
