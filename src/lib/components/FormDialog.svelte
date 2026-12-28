<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import type { Snippet } from 'svelte';
	import Drawer from '#lib/components/Drawer.svelte';

	let {
		title,
		short,
		quiet = false,
		open = $bindable(false),
		onOpenChange,
		children
	}: {
		/** Names both the dialog and the button that opens it. */
		title: string;
		/** How the title starts, for a button that says only this on phones. */
		short?: string;
		/** For a page that has a more important button. */
		quiet?: boolean;
		open?: boolean;
		onOpenChange?: (open: boolean) => void;
		children: Snippet;
	} = $props();
</script>

<Drawer {title} bind:open {onOpenChange} {children}>
	{#snippet trigger(props)}
		<button {...props} class={['button', quiet && 'quiet']}>
			<Plus />
			<span>
				{#if short}
					{short}<span class="max-sm:sr-only">{title.slice(short.length)}</span>
				{:else}
					{title}
				{/if}
			</span>
		</button>
	{/snippet}
</Drawer>
