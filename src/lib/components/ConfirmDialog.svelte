<script lang="ts">
	import type { Snippet } from 'svelte';
	import { AlertDialog } from 'bits-ui';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { needsLogin } from '#lib/saving.ts';
	import { toast } from '#lib/toasts.svelte.ts';

	let {
		title,
		confirm = title,
		action,
		onconfirm,
		fields = {},
		inputs,
		error = '',
		done,
		stay = false,
		open = $bindable(false),
		trigger,
		children
	}: {
		title: string;
		/** What the button that goes through with it says. */
		confirm?: string;
		/** The form action to run after confirming, and the hidden fields to send it. */
		action?: string;
		/** Runs instead of a form action, once the dialog is closed. */
		onconfirm?: () => void;
		fields?: Record<string, string>;
		/** Fields to fill in before confirming. */
		inputs?: Snippet;
		/** Why the action failed. With this, the dialog stays open to try again. */
		error?: string;
		/** What a toast says once the action is through. */
		done?: string;
		/** Reloads this page where the action would lead to another one. */
		stay?: boolean;
		open?: boolean;
		trigger?: Snippet<[Record<string, unknown>]>;
		children: Snippet;
	} = $props();

	let failed = $state(false);
	let cancel = $state<HTMLElement | null>(null);
	let form = $state<HTMLFormElement>();

	const close = enhance(({ cancel }) => {
		if (onconfirm) {
			cancel();
			open = false;
			onconfirm();
			return;
		}
		return async ({ result, update }) => {
			const ran = (result.type === 'success' || result.type === 'redirect') && !needsLogin(result);
			if (stay && ran) await refreshAll();
			else await update({ navigate: false });
			failed = result.type === 'failure' && error !== '';
			open = failed;
			if (done && ran) toast(done);
		};
	});
</script>

<AlertDialog.Root bind:open onOpenChange={() => (failed = false)}>
	{#if trigger}
		<AlertDialog.Trigger>
			{#snippet child({ props })}{@render trigger(props)}{/snippet}
		</AlertDialog.Trigger>
	{/if}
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
				<div class="actions">
					<AlertDialog.Cancel bind:ref={cancel} class="button quiet" type="button">
						Cancel
					</AlertDialog.Cancel>
					<button class="button danger">{confirm}</button>
				</div>
			</form>
		</AlertDialog.Content>
	</AlertDialog.Portal>
</AlertDialog.Root>
