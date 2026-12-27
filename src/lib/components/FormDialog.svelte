<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import type { Snippet } from 'svelte';
	import Drawer from '#lib/components/Drawer.svelte';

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

<Drawer {title} bind:open {onOpenChange} {children}>
	{#snippet trigger(props)}
		<button {...props} class="button"><Plus />{title}</button>
	{/snippet}
</Drawer>
