<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Copy from '@lucide/svelte/icons/copy';
	import { onMount } from 'svelte';
	import Tooltip from '#lib/components/Tooltip.svelte';

	let {
		value,
		label,
		icon = false,
		text = 'Copy',
		class: look = icon
			? 'icon -my-1 size-7 text-faded hover:text-ink'
			: 'text-button min-w-14 text-left'
	}: {
		value: string;
		label: string;
		icon?: boolean;
		/** What the tooltip of an icon says. */
		text?: string;
		/** Replaces the look, where it is a part of something else. */
		class?: string;
	} = $props();

	// The clipboard API only exists on HTTPS and localhost.
	let available = $state(true);
	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	onMount(() => {
		available = 'clipboard' in navigator;
		return () => clearTimeout(timer);
	});

	async function copy() {
		await navigator.clipboard.writeText(value);
		copied = true;
		clearTimeout(timer);
		timer = setTimeout(() => (copied = false), 2000);
	}
</script>

{#snippet button(props: Record<string, unknown>)}
	<button
		{...props}
		class={look}
		type="button"
		aria-label="{copied ? 'Copied' : 'Copy'} {label}"
		onclick={copy}
	>
		{#if icon}
			{#if copied}<Check class="size-4" />{:else}<Copy class="size-4" />{/if}
		{:else}
			{copied ? 'Copied' : 'Copy'}
		{/if}
	</button>
{/snippet}

{#if available && icon}
	<Tooltip text={copied ? 'Copied' : text} stay trigger={button} />
{:else if available}
	{@render button({})}
{/if}
