<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';

	let { organization, nav, children }: { organization?: string; nav?: Snippet; children: Snippet } =
		$props();
</script>

<div class="app">
	<header>
		<a class="wordmark" href={resolve('/')}>bub</a>
		<a class="org" href={resolve('/o')}>{organization ?? 'Organizations'}</a>
		<nav>{@render nav?.()}</nav>
		{#if page.data.isAdmin}
			<a
				href={resolve('/admin')}
				aria-current={page.route.id?.startsWith('/admin') ? 'page' : undefined}
			>
				Instance settings
			</a>
		{/if}
		<a href={resolve('/account')} aria-current={page.route.id === '/account' ? 'page' : undefined}>
			Account
		</a>
		<form method="post" action={resolve('/logout')}>
			<button class="text-button">Log out</button>
		</form>
	</header>
	<main>{@render children()}</main>
</div>

<style>
	.app {
		min-height: 100svh;
	}

	header {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.5rem 1.5rem;
		padding: 1rem var(--gutter) 1.1rem;
		color: #ffffff;
		background: var(--header);
	}

	header :focus-visible {
		outline-color: var(--yellow);
	}

	.wordmark {
		font-size: 1.75rem;
		font-weight: 900;
		line-height: 1;
		letter-spacing: -0.03em;
		text-decoration: none;
	}

	.org {
		overflow: hidden;
		max-width: 16rem;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	nav {
		display: flex;
		gap: 1.25rem;
		margin-right: auto;
	}

	header > a:not(.wordmark),
	nav :global(a) {
		font-weight: 500;
		text-decoration: none;
	}

	header > a:not(.wordmark):is(:hover, [aria-current]),
	nav :global(a:is(:hover, [aria-current])) {
		text-decoration: underline;
		text-decoration-thickness: 0.16em;
	}

	main {
		max-width: 64rem;
		padding: clamp(2rem, 5vw, 3.5rem) var(--gutter);
	}

	main :global(h1) {
		font-size: clamp(1.75rem, 4vw, 2.75rem);
		font-weight: 600;
		line-height: 1.1;
		letter-spacing: -0.02em;
		overflow-wrap: anywhere;
	}

	main :global(h2) {
		font-size: 1.35rem;
		font-weight: 600;
	}

	main :global(.title) {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 1.75rem;
	}

	main :global(.narrow) {
		max-width: 34rem;
	}

	main :global(.rows) {
		padding: 0;
		border-top: 1px solid var(--line);
		list-style: none;
	}

	main :global(.rows > li) {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1.5rem;
		padding: 0.9rem 0;
		border-bottom: 1px solid var(--line);
	}
</style>
