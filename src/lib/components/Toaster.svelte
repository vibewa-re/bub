<script lang="ts">
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import X from '@lucide/svelte/icons/x';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import { dismiss, toasts } from '#lib/toasts.svelte.ts';

	const DURATION = 5000;

	/** Nothing disappears while someone points at it or tabs through it. */
	let held = $state(false);

	const expire = (id: number) => () => {
		if (held) return;
		const timer = setTimeout(() => dismiss(id), DURATION);
		return () => clearTimeout(timer);
	};
</script>

<!-- Always there, because screen readers only announce changes to a region they know. -->
<div
	class="toaster pointer-events-none fixed z-30 grid justify-items-end gap-2"
	role="status"
	onpointerenter={() => (held = true)}
	onpointerleave={() => (held = false)}
	onfocusin={() => (held = true)}
	onfocusout={() => (held = false)}
>
	{#each toasts as { id, message, tone, copy } (id)}
		<div
			class="toast pointer-events-auto flex w-full items-center gap-3 rounded-xl border border-line bg-muted py-2 pr-2 pl-4 text-ink shadow-2xl sm:w-96"
			{@attach expire(id)}
		>
			{#if tone === 'error'}
				<TriangleAlert class="size-5 flex-none text-red" />
			{:else}
				<CircleCheck class="size-5 flex-none text-green" />
			{/if}
			<span class="min-w-0 flex-1 py-1 leading-snug wrap-anywhere">{message}</span>
			{#if copy}<CopyButton value={copy} label={copy} />{/if}
			<button
				class="icon small"
				type="button"
				aria-label="Dismiss"
				onclick={() => {
					held = false;
					dismiss(id);
				}}
			>
				<X />
			</button>
		</div>
	{/each}
</div>

<style>
	.toaster {
		right: max(1rem, var(--safe-right));
		bottom: max(1rem, var(--safe-bottom));
		left: max(1rem, var(--safe-left));
	}

	/* Above the actions for selected links. */
	:global(.app:has(.selection-bar)) .toaster {
		bottom: calc(max(1rem, var(--safe-bottom)) + 7.25rem);

		@media (width >= 40rem) {
			bottom: calc(max(1rem, var(--safe-bottom)) + 4rem);
		}
	}

	@media (prefers-reduced-motion: no-preference) {
		.toast {
			transition:
				translate var(--motion),
				opacity var(--motion);
		}

		@starting-style {
			.toast {
				translate: 0 1rem;
				opacity: 0;
			}
		}
	}
</style>
