<script lang="ts">
	import Building from '@lucide/svelte/icons/building-complex';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Menu from '@lucide/svelte/icons/menu';
	import Settings from '@lucide/svelte/icons/settings';
	import User from '@lucide/svelte/icons/user';
	import X from '@lucide/svelte/icons/x';
	import { tick, type Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { Avatar, BitsConfig, Dialog, DropdownMenu } from 'bits-ui';
	import { onNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Toaster from '#lib/components/Toaster.svelte';

	let { top, nav, children }: { top?: Snippet; nav?: Snippet; children: Snippet } = $props();

	let drawerOpen = $state(false);
	let drawer = $state<HTMLElement>();
	let logout = $state<HTMLFormElement>();

	let account = $derived(page.data.account);

	const current = (matches: boolean | undefined) => (matches ? 'page' : undefined);

	// The next page may bring its own header and drawer, so let this one slide out first.
	onNavigate(async () => {
		drawerOpen = false;
		await tick();
		await Promise.allSettled(drawer?.getAnimations().map(({ finished }) => finished) ?? []);
	});

	// The drawer hides once the sidebar fits, and must not keep the page locked behind it.
	const wide = new MediaQuery('width >= 60rem');
	$effect(() => {
		if (wide.current) drawerOpen = false;
	});
</script>

{#snippet accountLink(props: Record<string, unknown>)}
	<a {...props} href={resolve('/account')} aria-current={current(page.route.id === '/account')}>
		<User />Account
	</a>
{/snippet}

{#snippet adminLink(props: Record<string, unknown>)}
	<a
		{...props}
		href={resolve('/admin')}
		aria-current={current(page.route.id?.startsWith('/admin'))}
	>
		<Settings />Instance settings
	</a>
{/snippet}

{#snippet accountItem({ props }: { props: Record<string, unknown> })}
	{@render accountLink(props)}
{/snippet}

{#snippet adminItem({ props }: { props: Record<string, unknown> })}
	{@render adminLink(props)}
{/snippet}

{#snippet sidebar()}
	{@render top?.()}
	<nav class="grid gap-1">
		{#if nav}
			{@render nav()}
		{:else}
			<a class="nav-link" href={resolve('/o')} aria-current={current(page.route.id === '/o')}>
				<Building />Organizations
			</a>
			{@render accountLink({ class: 'nav-link' })}
			{#if page.data.isAdmin}{@render adminLink({ class: 'nav-link' })}{/if}
		{/if}
	</nav>
{/snippet}

<BitsConfig defaultPortalTo=".app">
	<div class="app grid min-h-svh bg-black text-ink">
		<header class="sticky top-0 z-2 col-span-full flex items-center gap-4 bg-black text-white">
			<Dialog.Root bind:open={drawerOpen}>
				<Dialog.Trigger class="icon -mx-2 nav:hidden" aria-label="Open navigation">
					<Menu />
				</Dialog.Trigger>
				<Dialog.Portal>
					<Dialog.Overlay class="overlay drawer-overlay nav:hidden" />
					<Dialog.Content>
						{#snippet child({ props })}
							<div
								{...props}
								bind:this={drawer}
								class="sidebar drawer fixed z-10 overflow-y-auto overscroll-contain bg-black text-white nav:hidden"
							>
								<div
									class="flex h-(--header-height) items-center justify-between pt-(--safe-top) pl-3"
								>
									<Dialog.Title class="wordmark">bub</Dialog.Title>
									<Dialog.Close class="icon" aria-label="Close navigation">
										<X />
									</Dialog.Close>
								</div>
								{@render sidebar()}
							</div>
						{/snippet}
					</Dialog.Content>
				</Dialog.Portal>
			</Dialog.Root>
			<a class="wordmark" href={resolve('/')}>bub</a>
			<DropdownMenu.Root>
				<DropdownMenu.Trigger
					class="ml-auto grid size-9 flex-none rounded-full ring-blue-bright hover:ring-3 data-[state=open]:ring-3"
					aria-label="Open user menu"
				>
					<Avatar.Root>
						{#snippet child({ props })}
							<span
								{...props}
								class="grid size-full place-items-center overflow-hidden rounded-full bg-white leading-none font-bold text-blue"
							>
								<Avatar.Image
									class="size-full object-cover"
									src={account?.avatar}
									alt=""
									referrerpolicy="no-referrer"
								/>
								<Avatar.Fallback>
									{[...(account?.name ?? '')][0]?.toUpperCase()}
								</Avatar.Fallback>
							</span>
						{/snippet}
					</Avatar.Root>
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content
						class="menu w-64"
						align="end"
						sideOffset={8}
						collisionPadding={8}
						preventScroll={false}
					>
						<div class="grid px-3 py-1.5 wrap-anywhere">
							<strong class="font-semibold">{account?.name}</strong>
							<small class="text-faded">{account?.email}</small>
						</div>
						<DropdownMenu.Separator class="my-2 border-t border-line" />
						<DropdownMenu.Item class="menu-link" child={accountItem} />
						{#if page.data.isAdmin}<DropdownMenu.Item class="menu-link" child={adminItem} />{/if}
						<DropdownMenu.Item
							class="menu-link cursor-pointer text-signal"
							onSelect={() => logout?.requestSubmit()}
						>
							<LogOut />Log out
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>
			<!-- Outside the menu, which is gone by the time the form is sent. -->
			<form method="post" action={resolve('/logout')} bind:this={logout} hidden></form>
		</header>

		<aside class="sidebar sticky self-start overflow-y-auto bg-black text-white max-nav:hidden">
			{@render sidebar()}
		</aside>

		<div class="card bg-surface">
			<main class="mx-auto max-w-5xl">
				{@render children()}
			</main>
		</div>
		<Toaster />
	</div>
</BitsConfig>

<style>
	.app {
		--header-height: calc(3.5rem + var(--safe-top));
		--edge: max(1.25rem, var(--safe-left), var(--safe-right));
		--corner: 1.25rem;

		grid-template: var(--header-height) 1fr / calc(15rem + var(--safe-left)) minmax(0, 1fr);
	}

	header,
	.sidebar {
		--focus: var(--color-blue-soft);
	}

	header {
		padding: var(--safe-top) var(--edge) 0;
	}

	.sidebar {
		--focus-offset: -3px;

		padding: 0 0.5rem max(0.5rem, var(--safe-bottom)) calc(0.5rem + var(--safe-left));
	}

	aside {
		top: var(--header-height);
		max-height: calc(100svh - var(--header-height));
	}

	main {
		padding: clamp(2rem, 5vw, 3.5rem) var(--gutter) max(3rem, var(--safe-bottom));
	}

	/* The page scrolls under the header, so keep what gets focus clear of it. */
	main :global(:is(a, button, input, select, textarea)) {
		scroll-margin-top: calc(var(--header-height) + 1rem);
	}

	.drawer {
		inset: 0 auto 0 0;
		width: min(18rem + var(--safe-left), 100vw - 3rem);
	}

	@media (prefers-reduced-motion: no-preference) {
		.drawer {
			transition: translate 0.18s ease-out;
		}

		.drawer[data-ending-style] {
			translate: -100%;
			transition-timing-function: ease-in;
		}

		:global(.drawer-overlay) {
			transition: opacity 0.18s ease-out;
		}

		:global(.drawer-overlay[data-ending-style]) {
			opacity: 0;
		}

		@starting-style {
			.drawer {
				translate: -100%;
			}

			:global(.drawer-overlay) {
				opacity: 0;
			}
		}
	}

	.card {
		border-top-left-radius: var(--corner);
	}

	/* Keeps the corners round while the page scrolls under the header. */
	.card::before {
		--cutout: transparent calc(var(--corner) - 0.5px), var(--color-black) var(--corner);
		--left: radial-gradient(circle at 100% 100%, var(--cutout)) 0 0 / var(--corner) 100% no-repeat;
		--right: radial-gradient(circle at 0 100%, var(--cutout)) 100% 0 / var(--corner) 100% no-repeat;

		content: '';
		position: sticky;
		z-index: 1;
		top: var(--header-height);
		display: block;
		height: var(--corner);
		margin-bottom: calc(-1 * var(--corner));
		background: var(--left);
		pointer-events: none;
	}

	@media (width < 60rem) {
		.app {
			grid-template-columns: minmax(0, 1fr);
		}

		.card {
			border-top-right-radius: var(--corner);
		}

		.card::before {
			background: var(--left), var(--right);
		}
	}
</style>
