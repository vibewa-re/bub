<script lang="ts">
	import type { Snippet } from 'svelte';
	import { AlertDialog } from 'bits-ui';
	import { enhance } from '$app/forms';

	let {
		title,
		confirm = title,
		action,
		fields = {},
		inputs,
		error = '',
		trigger,
		children
	}: {
		title: string;
		/** What the button that goes through with it says. */
		confirm?: string;
		/** The form action to run after confirming, and the hidden fields to send it. */
		action: string;
		fields?: Record<string, string>;
		/** Fields to fill in before confirming. */
		inputs?: Snippet;
		/** Why the action failed. With this, the dialog stays open to try again. */
		error?: string;
		trigger: Snippet<[Record<string, unknown>]>;
		children: Snippet;
	} = $props();

	let open = $state(false);
	let failed = $state(false);
	let cancel = $state<HTMLElement | null>(null);
	let form = $state<HTMLFormElement>();

	const close = enhance(() => async ({ result, update }) => {
		await update();
		failed = result.type === 'failure' && error !== '';
		open = failed;
	});
</script>

<AlertDialog.Root bind:open onOpenChange={() => (failed = false)}>
	<AlertDialog.Trigger>
		{#snippet child({ props })}{@render trigger(props)}{/snippet}
	</AlertDialog.Trigger>
	<AlertDialog.Portal>
		<AlertDialog.Overlay class="overlay" />
		<AlertDialog.Content
			class="dialog"
			onOpenAutoFocus={(event) => {
				event.preventDefault();
				const field = form?.querySelector<HTMLElement>('input:not([type=hidden])');
				(field ?? cancel)?.focus();
			}}
		>
			<AlertDialog.Title>
				{#snippet child({ props })}<h2 {...props}>{title}</h2>{/snippet}
			</AlertDialog.Title>
			<AlertDialog.Description class="wrap-anywhere">
				{@render children()}
			</AlertDialog.Description>
			<form class="form" method="post" {action} bind:this={form} {@attach close}>
				{#each Object.entries(fields) as [name, value] (name)}
					<input type="hidden" {name} {value} />
				{/each}
				{@render inputs?.()}
				<p class="error" role="alert">{failed ? error : ''}</p>
				<div class="flex flex-wrap gap-4">
					<AlertDialog.Cancel bind:ref={cancel} class="button quiet" type="button">
						Cancel
					</AlertDialog.Cancel>
					<button class="button danger">{confirm}</button>
				</div>
			</form>
		</AlertDialog.Content>
	</AlertDialog.Portal>
</AlertDialog.Root>
