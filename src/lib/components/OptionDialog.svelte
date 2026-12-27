<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import Drawer from '#lib/components/Drawer.svelte';

	let {
		icon: Icon,
		label,
		on,
		check = () => '',
		save,
		clear,
		onopen,
		children
	}: {
		icon: Component;
		/** Names the option, both on its button and above its fields. */
		label: string;
		on: boolean;
		/** Says what is wrong with the fields, beyond what browsers check, or returns ''. */
		check?: () => string;
		/** Turns the option on with what the fields say. */
		save: () => void;
		/** Turns the option off. */
		clear: () => void;
		/** Fills the fields in, since closing without saving leaves them changed. */
		onopen?: () => void;
		children: Snippet;
	} = $props();

	let open = $state(false);
	let tried = $state(false);
	// Goes away by itself once the fields are right.
	let problem = $derived(tried ? check() : '');
</script>

<!-- One of a link's options: a button that shows whether it is on, and a dialog to change it. -->
<Drawer
	title={label}
	narrow
	bind:open
	onOpenChange={(opens) => {
		if (!opens) return;
		tried = false;
		onopen?.();
	}}
>
	{#snippet trigger(props)}
		<button {...props} class={['chip', on && 'on']} type="button">
			<Icon />{label}{#if on}<span class="sr-only">, on</span>{/if}
		</button>
	{/snippet}
	<form
		class="form"
		onsubmit={(event) => {
			event.preventDefault();
			tried = true;
			if (check()) return;
			save();
			open = false;
		}}
	>
		{@render children()}
		<p class="error" role="alert">{problem}</p>
		<div class="flex flex-wrap gap-2.5">
			<button class="button">Done</button>
			{#if on}
				<button
					class="button quiet"
					type="button"
					onclick={() => {
						clear();
						open = false;
					}}
				>
					Clear
				</button>
			{/if}
		</div>
	</form>
</Drawer>
