<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import AppShell from '#lib/components/AppShell.svelte';
	import { providerNames } from '#lib/email-providers.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// Copied once, so a failed attempt doesn't replace what was typed with the saved values.
	let fields = $state(
		untrack(() => ({
			provider: 'smtp',
			host: '',
			port: 587,
			security: 'starttls',
			username: '',
			region: '',
			accessKeyId: '',
			fromName: 'bub',
			fromAddress: '',
			...data.saved
		}))
	);
	let pending = $state(false);
	let codeInput = $state<HTMLInputElement>();

	let savedProvider = $derived(data.saved?.provider);
	const unchanged = 'Leave empty to keep the saved one';
</script>

<svelte:head>
	<title>Email · bub</title>
</svelte:head>

<AppShell>
	<div class="title"><h1>Email</h1></div>

	{#if data.activeProvider}
		<p>Email is on, through {providerNames[data.activeProvider]}.</p>
	{:else if data.isOn}
		<p class="error">
			The saved email settings can't be read, probably because BETTER_AUTH_SECRET changed. Set email
			up again or turn it off.
		</p>
	{/if}

	{#if data.sentTo}
		<section class="code narrow">
			<h2>Enter the code</h2>
			<p>
				We sent a code to {data.sentTo}. The new settings take effect once you enter it.
			</p>
			<form class="form" method="post" action="?/confirm" {@attach enhance()}>
				<label class="field">
					Code
					<input
						bind:this={codeInput}
						name="code"
						inputmode="numeric"
						autocomplete="one-time-code"
						required
					/>
				</label>
				<p class="error" role="alert">{form?.codeMessage ?? ''}</p>
				<button class="button">Turn on</button>
			</form>
			<form method="post" action="?/cancel" {@attach enhance()}>
				<button class="text-button">Discard these settings</button>
			</form>
		</section>
	{/if}

	<form
		class="form narrow settings"
		method="post"
		action="?/test"
		{@attach enhance(() => {
			pending = true;
			return async ({ result, update }) => {
				await update({ reset: false });
				pending = false;
				if (result.type === 'success') codeInput?.focus();
			};
		})}
	>
		<fieldset class="fieldset">
			<legend>Send through</legend>
			<label class="choice">
				<input type="radio" name="provider" value="smtp" bind:group={fields.provider} />
				An SMTP server
			</label>
			<label class="choice">
				<input type="radio" name="provider" value="resend" bind:group={fields.provider} />
				Resend
			</label>
			<label class="choice">
				<input type="radio" name="provider" value="ses" bind:group={fields.provider} />
				Amazon SES
			</label>
		</fieldset>

		{#if fields.provider === 'smtp'}
			<div class="pair">
				<label class="field">
					Server
					<input
						name="host"
						bind:value={fields.host}
						placeholder="smtp.example.com"
						autocapitalize="none"
						spellcheck="false"
						required
					/>
				</label>
				<label class="field port">
					Port
					<input type="number" name="port" bind:value={fields.port} min="1" max="65535" required />
				</label>
			</div>
			<label class="field">
				Encryption
				<select name="security" bind:value={fields.security}>
					<option value="starttls">STARTTLS (usually port 587)</option>
					<option value="tls">TLS (usually port 465)</option>
					<option value="none">None</option>
				</select>
			</label>
			<label class="field">
				Username
				<input
					name="username"
					bind:value={fields.username}
					autocapitalize="none"
					autocomplete="off"
					spellcheck="false"
				/>
				<small>Leave empty if the server doesn't ask for one</small>
			</label>
			<label class="field">
				Password
				<input
					type="password"
					name="password"
					autocomplete="new-password"
					placeholder={data.saved?.provider === 'smtp' && data.saved.username ? unchanged : ''}
				/>
			</label>
		{:else if fields.provider === 'resend'}
			<label class="field">
				API key
				<input
					type="password"
					name="apiKey"
					autocomplete="new-password"
					placeholder={savedProvider === 'resend' ? unchanged : ''}
					required={savedProvider !== 'resend'}
				/>
			</label>
		{:else}
			<label class="field">
				Region
				<input
					name="region"
					bind:value={fields.region}
					placeholder="eu-west-1"
					autocapitalize="none"
					spellcheck="false"
					required
				/>
			</label>
			<label class="field">
				Access key ID
				<input
					name="accessKeyId"
					bind:value={fields.accessKeyId}
					autocomplete="off"
					spellcheck="false"
					required
				/>
			</label>
			<label class="field">
				Secret access key
				<input
					type="password"
					name="secretAccessKey"
					autocomplete="new-password"
					placeholder={savedProvider === 'ses' ? unchanged : ''}
					required={savedProvider !== 'ses'}
				/>
				<small>The key needs permission for ses:SendEmail</small>
			</label>
		{/if}

		<label class="field">
			Sender name
			<input name="fromName" bind:value={fields.fromName} maxlength="60" required />
		</label>
		<label class="field">
			Sender address
			<input
				type="email"
				name="fromAddress"
				bind:value={fields.fromAddress}
				placeholder="bub@example.com"
				autocomplete="off"
				required
			/>
		</label>

		{#if !data.isOn}
			<p>
				Once email is on, everyone has to confirm their address. People who haven't are logged out
				and get a link the next time they log in.
			</p>
		{/if}
		<p class="error" role="alert">{form?.message ?? ''}</p>
		<button class="button" disabled={pending}>Send a code to {data.ownEmail}</button>
	</form>

	{#if data.isOn}
		<form
			method="post"
			action="?/off"
			onsubmit={(event) => {
				if (!confirm('Turn email off and delete its settings?')) event.preventDefault();
			}}
		>
			<button class="text-button error">Turn email off</button>
		</form>
	{/if}
</AppShell>

<style>
	.code {
		display: grid;
		gap: 1.25rem;
		margin-top: 2rem;
	}

	.settings {
		margin: 2.5rem 0 3rem;
	}

	.pair {
		display: flex;
		gap: 1rem;
	}

	.pair .field {
		flex: 1;
		align-content: start;
	}

	.pair .port {
		flex: 0 0 7rem;
	}
</style>
