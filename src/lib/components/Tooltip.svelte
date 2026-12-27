<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Tooltip } from 'bits-ui';

	let {
		text,
		tap = false,
		stay = tap,
		trigger
	}: {
		text: string;
		/** Also opens by tapping. For things that do nothing else, since touch can't hover. */
		tap?: boolean;
		/** Stays open on a click, for when the text then says what happened. */
		stay?: boolean;
		trigger: Snippet<[Record<string, unknown>]>;
	} = $props();

	let open = $state(false);
</script>

<!-- Lets the pointer through, or it would be in the way of what it covers. -->
<Tooltip.Root
	bind:open
	disableCloseOnTriggerClick={stay}
	disableHoverableContent
	ignoreNonKeyboardFocus
>
	<Tooltip.Trigger onclick={tap ? () => (open = true) : undefined}>
		{#snippet child({ props })}{@render trigger(props)}{/snippet}
	</Tooltip.Trigger>
	<Tooltip.Portal>
		<Tooltip.Content
			class="pointer-events-none z-20 max-w-64 rounded-lg border border-line bg-muted px-2.5 py-1.5 text-sm text-ink shadow-2xl wrap-anywhere"
			sideOffset={6}
			collisionPadding={8}
		>
			{text}
		</Tooltip.Content>
	</Tooltip.Portal>
</Tooltip.Root>
