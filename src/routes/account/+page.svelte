<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { describeScopes } from '#lib/api/keys.ts';
	import AppShell from '#lib/components/AppShell.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import PictureForm from '#lib/components/PictureForm.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { saving } from '#lib/saving.ts';
	import type { PageProps } from './$types';
	import Passkeys from './Passkeys.svelte';
	import TwoFactor from './TwoFactor.svelte';

	let { data, form }: PageProps = $props();

	const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });

	// Set by the link that confirms a new address, until a form on this page is sent.
	let confirmation = $derived(form ? null : page.url.searchParams.get('email'));
	let emailMessage = $derived(
		confirmation === 'failed'
			? 'That link has expired or was already used. Enter your new address again to get another.'
			: (form?.emailMessage ?? '')
	);
	// A section's button stands out once there is something in that section to save.
	let name = $state(untrack(() => data.name));
	let newEmail = $state(untrack(() => form?.email ?? ''));
	let newPassword = $state('');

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
		{@attach saving('Name saved', () => (name = data.name))}
	>
		<label class="field">
			Name
			<input name="name" bind:value={name} autocomplete="name" required />
		</label>
		<p class="error" role="alert">{form?.nameMessage ?? ''}</p>
		<button class={['button', name === data.name && 'quiet']}>Save name</button>
	</form>

	<PictureForm
		title="Profile picture"
		noun="picture"
		picture={data.picture}
		message={form?.pictureMessage}
	>
		{#snippet preview(src)}
			<UserAvatar class="size-16 text-3xl" name={data.name} src={src ?? data.account?.avatar} />
		{/snippet}
	</PictureForm>

	<form class="form apart max-w-xl" method="post" action="?/email" {@attach enhance()}>
		<h2>Change email address</h2>
		<p>Your address is <strong class="wrap-anywhere">{data.email}</strong>.</p>
		<label class="field">
			New email address
			<input type="email" name="email" bind:value={newEmail} autocomplete="email" required />
		</label>
		<label class="field">
			Current password
			<input type="password" name="password" autocomplete="current-password" required />
		</label>
		<p class="error" role="alert">{emailMessage}</p>
		<button class={['button', !newEmail && 'quiet']}>Change email address</button>
		<p role="status" class="wrap-anywhere">
			{#if form?.sentTo}
				We sent a link to <strong>{form.sentTo}</strong>. Open it within an hour, while logged in,
				to confirm the change. Until then, your old address stays.
			{:else if emailChanged}
				Email address changed. Use the new one to log in.
			{/if}
		</p>
	</form>

	<form class="form apart max-w-xl" method="post" action="?/password" {@attach enhance()}>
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
				bind:value={newPassword}
				autocomplete="new-password"
				minlength="8"
				maxlength="128"
				aria-describedby="password-hint"
				required
			/>
			<small id="password-hint">At least 8 characters</small>
		</label>
		<p class="error" role="alert">{form?.passwordMessage ?? ''}</p>
		<button class={['button', !newPassword && 'quiet']}>Change password</button>
		<p role="status">
			{form?.passwordChanged ? 'Password changed. Your other devices have been logged out.' : ''}
		</p>
	</form>

	<TwoFactor
		on={data.twoFactor}
		recoveryCodesLeft={data.recoveryCodesLeft}
		message={form?.twoFactorMessage}
	/>

	<Passkeys passkeys={data.passkeys} />

	{#if data.apps.length > 0}
		<section class="section max-w-xl">
			<h2>Connected apps</h2>
			<p>The programs that you let into your organizations. They act in your name there.</p>
			<ul class="rows">
				{#each data.apps as app (app.id)}
					<li class="flex-nowrap!">
						<div class="grid min-w-0 flex-1 leading-snug wrap-anywhere">
							<span><strong class="font-semibold">{app.app}</strong> in {app.organization}</span>
							<span class="text-sm">{describeScopes(app.scopes)}</span>
							<span class="text-sm text-faded">
								Connected on {day.format(app.createdAt)} ·
								{app.lastUsedAt ? `last used on ${day.format(app.lastUsedAt)}` : 'never used'}
							</span>
						</div>
						<ConfirmDialog
							title="Disconnect app"
							confirm="Disconnect"
							action="?/disconnectApp"
							done="App disconnected"
							fields={{ id: app.id }}
						>
							{#snippet trigger(props)}
								<button {...props} class="text-button error">Disconnect</button>
							{/snippet}
							<strong>{app.app}</strong> can't use {app.organization} in your name any more. You can connect
							it again.
						</ConfirmDialog>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<section class="section max-w-xl">
		<h2>Delete account</h2>
		{#if data.blockers.instance}
			<p>
				You're the only administrator of this instance.
				<a href={resolve('/admin')}>Appoint another one</a> first.
			</p>
		{/if}
		{#if data.blockers.organizations.length > 0}
			<p>
				You're the only admin of these organizations. Make another member an admin, or delete the
				organization in its settings first.
			</p>
			<ul class="rows wrapping">
				{#each data.blockers.organizations as { name, slug } (slug)}
					<li>
						<a class="name" href={resolve('/o/[org]/settings/members', { org: slug })}>{name}</a>
					</li>
				{/each}
			</ul>
		{/if}
		{#if !data.blockers.instance && data.blockers.organizations.length === 0}
			<ConfirmDialog title="Delete account" action="?/delete" error={form?.deleteMessage}>
				{#snippet trigger(props)}
					<button {...props} class="text-button error">Delete account</button>
				{/snippet}
				{#snippet inputs()}
					<label class="field">
						Current password
						<input type="password" name="password" autocomplete="current-password" required />
					</label>
				{/snippet}
				This deletes the account of <strong>{data.email}</strong> and removes you from all organizations.
				Their links stay, but invitations you sent stop working. This can't be undone.
			</ConfirmDialog>
		{/if}
	</section>
</AppShell>
