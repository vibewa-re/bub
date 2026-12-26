<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';
	import { Dialog } from 'bits-ui';

	let {
		title,
		open = $bindable(false),
		onOpenChange,
		children
	}: {
		/** Names both the dialog and the button that opens it. */
		title: string;
		open?: boolean;
		onOpenChange?: (open: boolean) => void;
		children: Snippet;
	} = $props();
</script>

<Dialog.Root bind:open {onOpenChange}>
	<Dialog.Trigger class="button"><Plus />{title}</Dialog.Trigger>
	<Dialog.Portal>
		<Dialog.Overlay class="overlay" />
		<Dialog.Content class="dialog">
			<Dialog.Title>
				{#snippet child({ props })}<h2 {...props} class="pr-10">{title}</h2>{/snippet}
			</Dialog.Title>
			{@render children()}
			<!-- Comes last, so that the first field gets the focus. -->
			<Dialog.Close class="icon absolute top-4 right-4" aria-label="Close">
				<X />
			</Dialog.Close>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
