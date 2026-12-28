<script lang="ts">
	import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
	import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
	import { onMount } from 'svelte';
	import { applyAction, enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import FormDialog from '#lib/components/FormDialog.svelte';
	import { addPasskey, PasskeyError } from '#lib/passkeys.ts';
	import { toast } from '#lib/toasts.svelte.ts';

	let { passkeys }: { passkeys: { id: string; name: string | null; createdAt: Date | null }[] } =
		$props();

	const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });

	let supported = $state(true);
	let open = $state(false);
	let message = $state('');
	let pending = $state(false);

	onMount(() => {
		supported = browserSupportsWebAuthn();
	});

	const add = enhance(({ formData }) => {
		pending = true;
		message = '';
		return async ({ result }) => {
			try {
				if (result.type === 'failure') {
					message = (result.data as { message: string }).message;
				} else if (result.type === 'success') {
					const { passkeyOptions } = result.data as {
						passkeyOptions: PublicKeyCredentialCreationOptionsJSON;
					};
					const name = formData.get('name') as string;
					if (await addPasskey(passkeyOptions, name.trim())) {
						await refreshAll();
						open = false;
						toast('Passkey added');
					} else {
						message = 'No passkey was created. Try again.';
					}
				} else {
					await applyAction(result);
				}
			} catch (cause) {
				message =
					cause instanceof PasskeyError ? cause.message : 'Something went wrong. Try again.';
			} finally {
				pending = false;
			}
		};
	});
</script>

<section class="mt-8 grid max-w-xl gap-3">
	<h2>Passkeys</h2>
	<p>
		Log in with your fingerprint, face or screen lock, or with a security key, instead of your
		password. This doesn't ask for a code, because a passkey is two factors in one.
	</p>
	{#if passkeys.length > 0}
		<ul class="rows">
			{#each passkeys as { id, name, createdAt } (id)}
				<li>
					<div class="grid min-w-0 wrap-anywhere">
						<strong class="font-semibold">{name ?? 'Passkey'}</strong>
						{#if createdAt}
							<span class="text-faded">Added on {day.format(createdAt)}</span>
						{/if}
					</div>
					<ConfirmDialog
						title="Remove passkey"
						action="?/removePasskey"
						fields={{ passkey: id }}
						done="Passkey removed"
					>
						{#snippet trigger(props)}
							<button {...props} class="text-button" aria-label="Remove {name ?? 'passkey'}">
								Remove
							</button>
						{/snippet}
						<strong>{name ?? 'This passkey'}</strong> can't be used to log in anymore. Your device may
						still offer it until you delete it there too.
					</ConfirmDialog>
				</li>
			{/each}
		</ul>
	{/if}
	{#if supported}
		<FormDialog title="Add passkey" quiet bind:open onOpenChange={() => (message = '')}>
			<form class="form" method="post" action="?/addPasskey" {@attach add}>
				<label class="field">
					Current password
					<input type="password" name="password" autocomplete="current-password" required />
				</label>
				<label class="field">
					Name (optional)
					<input name="name" maxlength="50" autocomplete="off" aria-describedby="passkey-hint" />
					<small id="passkey-hint">To recognize it later, such as "Work laptop"</small>
				</label>
				<p class="error" role="alert">{message}</p>
				<button class="button" disabled={pending}>Continue</button>
			</form>
		</FormDialog>
	{:else}
		<p>Your browser doesn't support passkeys, or bub isn't opened over HTTPS.</p>
	{/if}
</section>
