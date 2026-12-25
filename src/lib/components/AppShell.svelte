<script lang="ts">
	import type { Snippet } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';

	let { organization, nav, children }: { organization?: string; nav?: Snippet; children: Snippet } =
		$props();

	let drawer = $state<HTMLElement>();
	let userMenu = $state<HTMLElement>();

	let account = $derived(page.data.account);

	const initial = (name = '') => [...name][0]?.toUpperCase();
	const current = (matches: boolean | undefined) => (matches ? 'page' : undefined);

	// Following a link inside a menu keeps this header, so the menu wouldn't close by itself.
	afterNavigate(() => {
		drawer?.hidePopover();
		userMenu?.hidePopover();
	});
</script>

{#snippet accountLinks()}
	<a href={resolve('/account')} aria-current={current(page.route.id === '/account')}>Account</a>
	{#if page.data.isAdmin}
		<a href={resolve('/admin')} aria-current={current(page.route.id?.startsWith('/admin'))}>
			Instance settings
		</a>
	{/if}
{/snippet}

{#snippet sidebar()}
	{#if organization}
		<a class="organization" href={resolve('/o')}>
			<span class="tile" aria-hidden="true">{initial(organization)}</span>
			<span class="name">{organization}</span>
			<small>Switch organization</small>
		</a>
	{/if}
	<nav>
		{#if nav}
			{@render nav()}
		{:else}
			<a href={resolve('/o')} aria-current={current(page.route.id === '/o')}>Organizations</a>
			{@render accountLinks()}
		{/if}
	</nav>
{/snippet}

<div class="app">
	<header>
		<button class="icon toggle" type="button" popovertarget="drawer" aria-label="Open navigation">
			<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
				<path d="M4 6.5h16M4 12h16M4 17.5h16" />
			</svg>
		</button>
		<a class="wordmark" href={resolve('/')}>bub</a>
		<button class="icon avatar" type="button" popovertarget="user-menu" aria-label="Open user menu">
			{initial(account?.name)}
		</button>
	</header>

	<aside class="sidebar">{@render sidebar()}</aside>

	<div class="card">
		<main>{@render children()}</main>
	</div>

	<div class="sidebar drawer" id="drawer" popover bind:this={drawer}>
		<div class="top">
			<span class="wordmark">bub</span>
			<button
				class="icon"
				type="button"
				popovertarget="drawer"
				popovertargetaction="hide"
				aria-label="Close navigation"
			>
				<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
					<path d="m6 6 12 12M18 6 6 18" />
				</svg>
			</button>
		</div>
		{@render sidebar()}
	</div>

	<div class="menu" id="user-menu" popover bind:this={userMenu}>
		<div class="identity">
			<strong>{account?.name}</strong>
			<small>{account?.email}</small>
		</div>
		<hr />
		{@render accountLinks()}
		<form method="post" action={resolve('/logout')}>
			<button>Log out</button>
		</form>
	</div>
</div>

<style>
	/* A coloured frame, with the content as a card on top of it. */
	.app {
		--header-height: calc(3.5rem + var(--safe-top));
		--edge: max(1.25rem, var(--safe-left), var(--safe-right));
		--corner: 1.25rem;

		display: grid;
		grid-template-rows: var(--header-height) 1fr;
		grid-template-columns: calc(15rem + var(--safe-left)) minmax(0, 1fr);
		min-height: 100svh;
		background: var(--header);
	}

	header {
		position: sticky;
		z-index: 2;
		top: 0;
		display: flex;
		grid-column: 1 / -1;
		align-items: center;
		gap: 1rem;
		padding: var(--safe-top) var(--edge) 0;
		color: #ffffff;
		background: var(--header);
	}

	header :focus-visible,
	.sidebar :global(:focus-visible) {
		outline-color: var(--yellow);
	}

	.wordmark {
		font-size: 1.75rem;
		font-weight: 900;
		line-height: 1;
		letter-spacing: -0.03em;
		text-decoration: none;
	}

	.card {
		color: var(--text);
		background: var(--surface);
		border-top-left-radius: var(--corner);
	}

	/* Keeps the corner round while the page scrolls under the header. */
	.card::before {
		--cutout: transparent calc(var(--corner) - 0.5px), var(--header) var(--corner);

		content: '';
		position: sticky;
		z-index: 1;
		top: var(--header-height);
		display: block;
		height: var(--corner);
		margin-bottom: calc(-1 * var(--corner));
		background: radial-gradient(circle at 100% 100%, var(--cutout)) 0 0 / var(--corner)
			var(--corner) no-repeat;
		pointer-events: none;
	}

	.sidebar {
		padding: 0.25rem 0.5rem max(0.5rem, var(--safe-bottom)) calc(0.5rem + var(--safe-left));
		color: #ffffff;
		background: var(--header);
	}

	aside {
		position: sticky;
		top: var(--header-height);
		align-self: start;
		overflow-y: auto;
		max-height: calc(100svh - var(--header-height));
	}

	.sidebar nav {
		display: grid;
		gap: 0.25rem;
	}

	.sidebar nav :global(a),
	.menu :global(a),
	.menu form button {
		display: block;
		width: 100%;
		padding: 0.6rem 0.75rem;
		border: 0;
		border-radius: 0.5rem;
		font-weight: 500;
		text-align: left;
		text-decoration: none;
		color: inherit;
		background: none;
		cursor: pointer;
	}

	.sidebar nav :global(a:hover),
	.sidebar .icon:hover,
	.toggle:hover {
		background: rgb(255 255 255 / 0.12);
	}

	.sidebar nav :global(a[aria-current]) {
		font-weight: 700;
		background: rgb(255 255 255 / 0.2);
	}

	.sidebar :global(:focus-visible),
	.menu :global(:focus-visible) {
		outline-offset: -3px;
	}

	.organization {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 0 0.75rem;
		align-items: center;
		margin-bottom: 0.75rem;
		padding: 0.5rem;
		border-radius: 0.5rem;
		line-height: 1.25;
		text-decoration: none;
		background: rgb(255 255 255 / 0.1);
	}

	.organization:hover {
		background: rgb(255 255 255 / 0.2);
	}

	.tile {
		display: grid;
		grid-row: 1 / 3;
		place-items: center;
		width: 2.5rem;
		height: 2.5rem;
		border-radius: 0.375rem;
		font-size: 1.25rem;
		font-weight: 700;
		color: var(--navy);
		background: var(--yellow);
	}

	.name {
		overflow: hidden;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.icon {
		display: grid;
		flex: none;
		place-items: center;
		width: 2.5rem;
		height: 2.5rem;
		padding: 0;
		border: 0;
		border-radius: 0.5rem;
		color: inherit;
		background: none;
		cursor: pointer;
	}

	.icon path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}

	.toggle {
		display: none;
		/* Lines the icon itself up with the page below. */
		margin: 0 -0.5rem;
	}

	.avatar {
		width: 2.25rem;
		height: 2.25rem;
		margin-left: auto;
		border-radius: 50%;
		font-weight: 700;
		line-height: 1;
		color: var(--blue);
		background: #ffffff;
	}

	.avatar:hover {
		background: var(--yellow);
	}

	.menu {
		position: fixed;
		inset: calc(var(--header-height) + 0.25rem) var(--edge) auto auto;
		width: 16rem;
		max-width: calc(100vw - 2 * var(--edge));
		padding: 0.5rem;
		border: 1px solid var(--line);
		border-radius: 0.75rem;
		color: var(--text);
		background: var(--surface);
		box-shadow: 0 0.75rem 2rem rgb(10 10 36 / 0.25);
	}

	.menu :global(:focus-visible) {
		outline-color: var(--accent);
	}

	.menu :global(a:is(:hover, [aria-current])),
	.menu form button:hover {
		background: var(--muted);
	}

	.menu :global(a[aria-current]) {
		font-weight: 700;
		color: var(--accent);
	}

	.menu form button {
		color: var(--signal);
	}

	.menu hr {
		margin: 0.5rem 0;
		border: 0;
		border-top: 1px solid var(--line);
	}

	.identity {
		display: grid;
		padding: 0.4rem 0.75rem;
		overflow-wrap: anywhere;
	}

	.identity strong {
		font-weight: 600;
	}

	.identity small {
		color: var(--faded);
	}

	.drawer {
		position: fixed;
		inset: 0 auto 0 0;
		width: min(18rem + var(--safe-left), 100vw - 3rem);
		height: 100dvh;
		max-height: none;
		padding-top: 0;
		border: 0;
		overscroll-behavior: contain;
	}

	.drawer::backdrop {
		background: rgb(10 10 36 / 0.6);
	}

	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: var(--header-height);
		margin-bottom: 0.25rem;
		padding: var(--safe-top) 0 0 0.75rem;
	}

	@media (max-width: 60rem) {
		.app {
			grid-template-columns: minmax(0, 1fr);
		}

		.toggle {
			display: grid;
		}

		aside {
			display: none;
		}

		.card {
			border-top-right-radius: var(--corner);
		}

		.card::before {
			background:
				radial-gradient(circle at 100% 100%, var(--cutout)) 0 0 / var(--corner) var(--corner)
					no-repeat,
				radial-gradient(circle at 0 100%, var(--cutout)) 100% 0 / var(--corner) var(--corner)
					no-repeat;
		}
	}

	@media (min-width: 60.01rem) {
		.drawer {
			display: none;
		}
	}

	@media (prefers-reduced-motion: no-preference) {
		.drawer {
			transition: translate 0.18s ease-out;
		}

		@starting-style {
			.drawer:popover-open {
				translate: -100%;
			}
		}
	}

	main {
		max-width: 64rem;
		margin: 0 auto;
		padding: clamp(2rem, 5vw, 3.5rem) var(--gutter)
			max(clamp(2rem, 5vw, 3.5rem), var(--safe-bottom));
	}

	/* The page scrolls under the header, so keep what gets focus clear of it. */
	main :global(:is(a, button, input, select, textarea)) {
		scroll-margin-top: calc(var(--header-height) + 1rem);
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
