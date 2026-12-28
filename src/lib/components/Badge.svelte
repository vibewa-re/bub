<script lang="ts">
	import type { Component } from 'svelte';
	import Tooltip from '#lib/components/Tooltip.svelte';

	let {
		icon: Icon,
		count,
		label,
		href
	}: {
		icon: Component;
		count: number;
		label: string;
		/** Where to read more about it. */
		href?: string;
	} = $props();

	const compact = new Intl.NumberFormat('en', { notation: 'compact' });
</script>

<!-- The icon stands for the word, which is still there for screen readers and on hover. -->
<!-- eslint-disable svelte/no-navigation-without-resolve -- `href` comes resolved -->
<Tooltip text="{count} {label}">
	{#snippet trigger(props)}
		<svelte:element
			this={href ? 'a' : 'span'}
			{...props}
			type={undefined}
			{href}
			class={['badge', !href && 'plain', count === 0 && 'text-faded']}
		>
			<Icon />
			{compact.format(count)}
			<span class="sr-only">{label}</span>
		</svelte:element>
	{/snippet}
</Tooltip>
