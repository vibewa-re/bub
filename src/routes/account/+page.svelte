<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import AppShell from '#lib/components/AppShell.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let nameSaved = $state(false);

	// Set by the link that confirms a new address, until a form on this page is sent.
	let confirmation = $derived(form ? null : page.url.searchParams.get('email'));
	let emailMessage = $derived(
		confirmation === 'failed'
			? 'That link has expired or was already used. Enter your new address again to get another.'
			: (form?.emailMessage ?? '')
	);
	let emailChanged = $derived(confirmation === 'changed' || form?.emailChanged);
</script>

<svelte:head>
	<title>Account · bub</title>
</svelte:head>

<AppShell>
	<div class="title"><h1>Account</h1></div>

	<form
		class="form max-w-xl"
		method="post"
		action="?/name"
		{@attach enhance(() => {
			nameSaved = false;
			return async ({ result, update }) => {
				await update({ reset: false });
				nameSaved = result.type === 'success';
			};
		})}
	>
		<label class="field">
			Name
			<input name="name" value={data.name} autocomplete="name" required />
		</label>
		<p class="error" role="alert">{form?.nameMessage ?? ''}</p>
		<div class="flex items-center gap-4">
			<button class="button">Save</button>
			<span role="status">{nameSaved ? 'Saved' : ''}</span>
		</div>
	</form>

	<form class="form mt-12 max-w-xl" method="post" action="?/email" {@attach enhance()}>
		<h2>Change email address</h2>
		<p>Your address is <strong class="wrap-anywhere">{data.email}</strong>.</p>
		<label class="field">
			New email address
			<input type="email" name="email" value={form?.email ?? ''} autocomplete="email" required />
		</label>
		<label class="field">
			Current password
			<input type="password" name="password" autocomplete="current-password" required />
		</label>
		<p class="error" role="alert">{emailMessage}</p>
		<button class="button">Change email address</button>
		<p role="status" class="wrap-anywhere">
			{#if form?.sentTo}
				We sent a link to <strong>{form.sentTo}</strong>. Open it within an hour, while logged in,
				to confirm the change. Until then, your old address stays.
			{:else if emailChanged}
				Email address changed. Use the new one to log in.
			{/if}
		</p>
	</form>

	<form class="form mt-12 max-w-xl" method="post" action="?/password" {@attach enhance()}>
		<h2>Change password</h2>
		<!-- Tells password managers which saved login to update. -->
		<input type="email" value={data.email} autocomplete="username" readonly hidden />
		<label class="field">
			Current password
			<input type="password" name="current" autocomplete="current-password" required />
		</label>
		<label class="field">
			New password
			<input
				type="password"
				name="new"
				autocomplete="new-password"
				minlength="8"
				maxlength="128"
				aria-describedby="password-hint"
				required
			/>
			<small id="password-hint">At least 8 characters</small>
		</label>
		<p class="error" role="alert">{form?.passwordMessage ?? ''}</p>
		<button class="button">Change password</button>
		<p role="status">
			{form?.passwordChanged ? 'Password changed. Your other devices have been logged out.' : ''}
		</p>
	</form>
</AppShell>
