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

	<main>
		<h1 class={{ long: title.length > 8 }}>{title}</h1>
		<div class="panel">{@render children()}</div>
	</main>
</div>

<style>
	.page {
		display: flex;
		flex-direction: column;
		min-height: 100svh;
		padding: calc(clamp(1.25rem, 2.5vw, 2rem) + var(--safe-top)) var(--gutter)
			max(clamp(1.5rem, 3vw, 2.5rem), var(--safe-bottom));
	}

	main {
		display: grid;
		flex: 1;
		grid-template-columns: 1fr minmax(0, 26rem);
		align-items: end;
		gap: 2rem 4rem;
		padding-top: 3rem;
	}

	h1 {
		font-size: clamp(3.5rem, 13vw, 13rem);
		font-weight: 600;
		line-height: 0.95;
		letter-spacing: -0.035em;
	}

	h1.long {
		font-size: clamp(2.75rem, 8vw, 8rem);
	}

	.panel {
		display: grid;
		gap: 1.25rem;
	}

	@media (max-width: 60rem) {
		main {
			grid-template-columns: minmax(0, 28rem);
			align-content: start;
		}
	}
</style>
