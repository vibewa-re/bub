<script lang="ts">
	import { applyAction, enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import CopyField from '#lib/components/CopyField.svelte';
	import Drawer from '#lib/components/Drawer.svelte';

	let {
		on,
		recoveryCodesLeft,
		message
	}: {
		on: boolean;
		recoveryCodesLeft: number;
		/** Why turning it off failed. */
		message?: string;
	} = $props();

	/** What the actions behind the steps answer. */
	type Answer = {
		message?: string;
		authenticator?: { qrCode: string; key: string };
		recoveryCodes?: string[];
	};

	let open = $state(false);
	let title = $state('');
	let action = $state('');
	let answer = $state<Answer>({});
	let pending = $state(false);
	let codes = $derived((answer.recoveryCodes ?? []).join('\n'));

	function start(next: { title: string; action: string }) {
		({ title, action } = next);
		answer = {};
		open = true;
	}

	const step = enhance(() => {
		pending = true;
		return async ({ result }) => {
			pending = false;
			if (result.type === 'success') {
				answer = result.data as Answer;
				if (answer.recoveryCodes) await refreshAll();
			} else if (result.type === 'failure') {
				// Keeps the QR code on screen after a wrong code.
				answer = { ...answer, ...(result.data as Answer) };
			} else {
				await applyAction(result);
			}
		};
	});
</script>

<section class="mt-8 grid max-w-xl gap-3">
	<h2>Two-factor authentication</h2>
	{#if on}
		<p>
			On. Logging in with your password also takes a code from your authenticator app. If you lose
			the app, you can use one of your recovery codes instead.
			<strong>
				{recoveryCodesLeft}
				{recoveryCodesLeft === 1 ? 'recovery code' : 'recovery codes'} left.
			</strong>
		</p>
		<div class="flex flex-wrap items-center gap-x-5 gap-y-3">
			<button
				class="button quiet"
				onclick={() => start({ title: 'New recovery codes', action: '?/replaceRecoveryCodes' })}
			>
				New recovery codes
			</button>
			<ConfirmDialog
				title="Turn off two-factor authentication"
				confirm="Turn off"
				action="?/turnOffTwoFactor"
				error={message}
				done="Two-factor authentication is off"
			>
				{#snippet trigger(props)}
					<button {...props} class="text-button error">Turn off</button>
				{/snippet}
				{#snippet inputs()}{@render password()}{/snippet}
				Your password will be enough to log in. Your recovery codes stop working, and you can remove bub
				from your authenticator app.
			</ConfirmDialog>
		</div>
	{:else}
		<p>
			Off. Turn it on to also ask for a code from an app on your phone when you log in with your
			password.
		</p>
		<button
			class="button quiet"
			onclick={() =>
				start({ title: 'Set up two-factor authentication', action: '?/setUpTwoFactor' })}
		>
			Set up
		</button>
	{/if}
</section>

{#snippet password()}
	<label class="field">
		Current password
		<input type="password" name="password" autocomplete="current-password" required />
	</label>
{/snippet}

<!-- Outside of the section, which changes as soon as two-factor authentication is on. -->
<Drawer {title} bind:open>
	{#if answer.recoveryCodes}
		<div class="grid gap-3">
			<p>
				Two-factor authentication is on. Save these recovery codes somewhere other than your phone,
				because bub won't show them again. Each one logs you in once if you lose your authenticator
				app. Any older ones have stopped working.
			</p>
			<ul class="grid grid-cols-2 gap-x-6 gap-y-2 rounded-lg bg-muted p-4 font-mono">
				{#each answer.recoveryCodes as code (code)}<li>{code}</li>{/each}
			</ul>
			<div class="flex flex-wrap items-center gap-x-5 gap-y-3">
				<CopyButton value={codes} label="recovery codes" />
				<a
					href="data:text/plain,{encodeURIComponent(`${codes}\n`)}"
					download="bub-recovery-codes.txt"
				>
					Download
				</a>
			</div>
			<button class="button" onclick={() => (open = false)}>I saved them</button>
		</div>
	{:else if answer.authenticator}
		<form class="form" method="post" action="?/confirmTwoFactor" {@attach step}>
			<p>Scan this with an authenticator app, such as the one in your password manager.</p>
			<img
				src={answer.authenticator.qrCode}
				alt="QR code for your authenticator app"
				class="w-52 rounded-lg"
			/>
			<div class="grid gap-1.5">
				<p>Or enter this key in the app:</p>
				<CopyField value={answer.authenticator.key} label="key" />
			</div>
			<label class="field">
				Code from the app
				<input name="code" inputmode="numeric" autocomplete="one-time-code" required />
			</label>
			<p class="error" role="alert">{answer.message ?? ''}</p>
			<button class="button" disabled={pending}>Turn on</button>
		</form>
	{:else}
		<form class="form" method="post" {action} {@attach step}>
			{@render password()}
			<p class="error" role="alert">{answer.message ?? ''}</p>
			<button class="button" disabled={pending}>Continue</button>
		</form>
	{/if}
</Drawer>
