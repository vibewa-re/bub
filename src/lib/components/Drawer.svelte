<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';
	import { Dialog } from 'bits-ui';

	let {
		title,
		narrow = false,
		menu = false,
		open = $bindable(false),
		onOpenChange,
		trigger,
		children
	}: {
		title: string;
		/** For a few fields, and to leave some of a dialog below it visible. */
		narrow?: boolean;
		/** For a list of things to choose from, which goes up to the edges. */
		menu?: boolean;
		open?: boolean;
		onOpenChange?: (open: boolean) => void;
		trigger?: Snippet<[Record<string, unknown>]>;
		children: Snippet;
	} = $props();

	/** How far down a swipe has to go to close the drawer, in pixels. */
	const FAR_ENOUGH = 80;

	let start = $state<number | null>(null);
	let dragged = $state(0);

	function release() {
		if (dragged > FAR_ENOUGH) open = false;
		start = null;
		dragged = 0;
	}
</script>

<!-- A dialog in the middle, or on phones a drawer from the bottom that can be swiped away. -->
<Dialog.Root bind:open {onOpenChange}>
	{#if trigger}
		<Dialog.Trigger>
			{#snippet child({ props })}{@render trigger(props)}{/snippet}
		</Dialog.Trigger>
	{/if}
	<Dialog.Portal>
		<Dialog.Overlay>
			{#snippet child({ props })}<div {...props} class="overlay shade"></div>{/snippet}
		</Dialog.Overlay>
		<Dialog.Content>
			{#snippet child({ props })}
				<div
					{...props}
					class={[
						'panel fixed z-10 flex flex-col border-line bg-surface text-ink shadow-2xl outline-none',
						start !== null && 'dragging',
						narrow && 'narrow'
					]}
					style:translate={dragged ? `0 ${dragged}px` : undefined}
				>
					<div
						class="grip relative flex-none px-4 pt-5 pb-2 sm:px-5"
						role="presentation"
						onpointerdown={(event) => {
							if (event.pointerType === 'mouse') return;
							event.currentTarget.setPointerCapture(event.pointerId);
							start = event.clientY;
						}}
						onpointermove={(event) => {
							if (start !== null) dragged = Math.max(0, event.clientY - start);
						}}
						onpointerup={release}
						onpointercancel={() => {
							start = null;
							dragged = 0;
						}}
					>
						<span
							class="absolute top-2 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-field-line sm:hidden"
						></span>
						<Dialog.Title>
							{#snippet child({ props })}<h2
									{...props}
									class={['pr-10 wrap-anywhere', menu && 'text-base']}
								>
									{title}
								</h2>{/snippet}
						</Dialog.Title>
					</div>
					<div
						class={[
							'body flex-1 overflow-y-auto overscroll-contain px-4 pt-1 sm:px-5',
							menu && 'menu-body'
						]}
					>
						{@render children()}
					</div>
					<!-- Comes last, so that the first field gets the focus. -->
					<Dialog.Close class="icon absolute top-3.5 right-2.5" aria-label="Close">
						<X />
					</Dialog.Close>
				</div>
			{/snippet}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>

<style>
	.panel {
		--away: 0 100%;
		--hidden: 1;

		/* Above the keyboard, where that covers the page. See keyboard.ts. */
		inset: auto 0 var(--visible-bottom, 0px);
		max-height: calc(var(--visible-height, 100dvh) - 2rem);
		border-radius: 1rem 1rem 0 0;
	}

	.grip {
		touch-action: none;
	}

	.body {
		padding-bottom: max(1rem, var(--safe-bottom));
	}

	.menu-body {
		padding-top: 0;
		padding-bottom: max(0.5rem, var(--safe-bottom));
	}

	.body :global(:is(input, textarea)) {
		scroll-margin-block: 1rem;
	}

	@media (width >= 40rem) {
		.panel {
			--away: 0 1rem;
			--hidden: 0;

			inset: 0;
			width: 30rem;
			height: fit-content;
			max-height: calc(100dvh - 2rem);
			margin: auto;
			padding: 0;
			border-width: 1px;
			border-radius: 0.75rem;
		}

		.panel.narrow {
			width: 23rem;
		}

		.grip {
			touch-action: auto;
		}
	}

	@media (prefers-reduced-motion: no-preference) {
		.panel {
			transition:
				translate 0.2s ease-out,
				opacity 0.2s ease-out;
		}

		.panel.dragging {
			transition: none;
		}

		.shade {
			transition: opacity 0.2s ease-out;
		}

		.panel[data-ending-style] {
			translate: var(--away);
			opacity: var(--hidden);
		}

		.shade[data-ending-style] {
			opacity: 0;
		}

		@starting-style {
			.panel {
				translate: var(--away);
				opacity: var(--hidden);
			}

			.shade {
				opacity: 0;
			}
		}
	}
</style>
