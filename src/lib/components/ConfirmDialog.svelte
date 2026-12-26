<script lang="ts">
	import type { Snippet } from 'svelte';
	import { AlertDialog } from 'bits-ui';
	import { enhance } from '$app/forms';

	let {
		title,
		confirm = title,
		action,
		fields = {},
		trigger,
		children
	}: {
		title: string;
		/** What the button that goes through with it says. */
		confirm?: string;
		/** The form action to run after confirming, and the hidden fields to send it. */
		action: string;
		fields?: Record<string, string>;
		trigger: Snippet<[Record<string, unknown>]>;
		children: Snippet;
	} = $props();

	let open = $state(false);
	let cancel = $state<HTMLElement | null>(null);

	const close = enhance(() => async ({ update }) => {
		await update();
		open = false;
	});
</script>

<AlertDialog.Root bind:open>
	<AlertDialog.Trigger>
		{#snippet child({ props })}{@render trigger(props)}{/snippet}
	</AlertDialog.Trigger>
	<AlertDialog.Portal>
		<AlertDialog.Overlay class="overlay" />
		<AlertDialog.Content
			class="dialog"
			onOpenAutoFocus={(event) => {
				event.preventDefault();
				cancel?.focus();
			}}
		>
			<AlertDialog.Title>
				{#snippet child({ props })}<h2 {...props}>{title}</h2>{/snippet}
			</AlertDialog.Title>
			<AlertDialog.Description class="wrap-anywhere">
				{@render children()}
			</AlertDialog.Description>
			<form class="flex flex-wrap gap-4" method="post" {action} {@attach close}>
				{#each Object.entries(fields) as [name, value] (name)}
					<input type="hidden" {name} {value} />
				{/each}
				<AlertDialog.Cancel bind:ref={cancel} class="button quiet" type="button">
					Cancel
				</AlertDialog.Cancel>
				<button class="button danger">{confirm}</button>
			</form>
		</AlertDialog.Content>
	</AlertDialog.Portal>
</AlertDialog.Root>
