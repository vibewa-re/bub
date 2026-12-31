<script lang="ts">
	import Blocks from '@lucide/svelte/icons/blocks';
	import Trash from '@lucide/svelte/icons/trash';
	import Unplug from '@lucide/svelte/icons/unplug';
	import { enhance } from '$app/forms';
	import { describeScopes } from '#lib/api/keys.ts';
	import ActionMenu from '#lib/components/ActionMenu.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import CopyField from '#lib/components/CopyField.svelte';
	import FormDialog from '#lib/components/FormDialog.svelte';
	import RadioGroup from '#lib/components/RadioGroup.svelte';
	import { MAX_APP_NAME_LENGTH } from '#lib/oauth.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
	const kinds = [
		{ value: 'confidential' as const, label: 'On a server, where it can keep a secret' },
		{ value: 'public' as const, label: "In a browser or on people's devices" }
	];

	let kind = $state<'confidential' | 'public'>('confidential');
	let creating = $state(false);
	// Emptied when the dialog opens or closes, so an error only shows up where it belongs.
	let message = $derived(form?.message);

	let deleted = $state({ id: '', name: '' });
	let deleting = $state(false);
	let revoked = $state({ id: '', app: '', member: '' });
	let revoking = $state(false);
</script>

<!-- An address that is too long for its line breaks after a slash, and not inside a word. -->
{#snippet address(uri: string)}
	{#each uri.split(/(?<=[^/]\/)(?=[^/])/) as part, at (at)}{part}<wbr />{/each}
{/snippet}

<svelte:head>
	<title>OAuth apps · bub</title>
</svelte:head>

<div class="title">
	<h1>OAuth apps</h1>
	<FormDialog
		title="New OAuth app"
		short="New"
		bind:open={creating}
		onOpenChange={() => (message = undefined)}
	>
		<form
			class="form"
			method="post"
			action="?/create"
			{@attach enhance(() => async ({ result, update }) => {
				await update({ navigate: false });
				if (result.type === 'success') creating = false;
			})}
		>
			<label class="field">
				Name
				<input
					name="name"
					placeholder="Dashboard"
					maxlength={MAX_APP_NAME_LENGTH}
					autocomplete="off"
					aria-describedby="name-hint"
					required
				/>
				<small id="name-hint">People see it when the app asks them for access.</small>
			</label>
			<label class="field">
				Redirect addresses
				<textarea
					name="redirectUris"
					rows="3"
					placeholder="https://example.com/callback"
					aria-describedby="redirect-hint"
					required></textarea>
				<small id="redirect-hint">
					Where people are sent back to with the code, one on each line.
				</small>
			</label>
			<RadioGroup legend="Where it runs" name="kind" options={kinds} bind:value={kind} />
			<p class="error" role="alert">{message ?? ''}</p>
			<button class="button">Create OAuth app</button>
		</form>
	</FormDialog>
</div>

<p class="mb-6 max-w-2xl">
	An OAuth app is a program that asks people to log in to bub and let it into one of their
	organizations, instead of holding an API key. It then acts in their name and can do what they can,
	or less. It sends them to <code>{data.addresses.authorize}</code> and gets its tokens from
	<code>{data.addresses.token}</code>, with PKCE.
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- no page, but a file -->
	<a href={data.addresses.metadata}>The server's metadata</a> has the rest.
</p>

<!-- On the page and not in a dialog, so that it is also there without JavaScript. -->
{#if form?.clientId}
	<div class="box mb-6 grid max-w-2xl gap-3" role="status">
		{#if form.secret}
			<p><strong>Copy the secret of your new app now.</strong> bub won't show it again.</p>
		{:else}
			<p><strong>Your new app is ready.</strong> It needs no secret.</p>
		{/if}
		<CopyField value={form.clientId} label="Client ID" />
		{#if form.secret}<CopyField value={form.secret} label="Client secret" />{/if}
	</div>
{/if}

<section class="grid gap-3">
	<h2>Apps of {data.org.name}</h2>
	{#if data.apps.length > 0}
		<ul class="rows">
			{#each data.apps as app (app.id)}
				<li class="flex-nowrap!">
					<span class="tile -mr-1 max-sm:hidden"><Blocks class="size-5" /></span>
					<div class="grid min-w-0 flex-1 leading-snug wrap-anywhere">
						<strong class="font-semibold">{app.name}</strong>
						<span class="text-sm">Client ID <code>{app.id}</code></span>
						<span class="text-sm">
							Sends people back to
							{#each app.redirectUris as uri, at (uri)}
								{at > 0 ? ', ' : ''}{@render address(uri)}
							{/each}
						</span>
						<span class="text-sm text-faded">
							{app.confidential ? 'Has a secret' : 'Has no secret'} · created
							{app.creator ? `by ${app.creator} ` : ''}on {day.format(app.createdAt)}
						</span>
					</div>
					<ActionMenu
						label="Actions for {app.name}"
						title={app.name}
						actions={[
							{
								icon: Trash,
								label: 'Delete',
								danger: true,
								run: () => {
									deleted = app;
									deleting = true;
								}
							}
						]}
					/>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="rounded-xl border border-line bg-field px-4 py-8 text-center">No OAuth apps yet.</p>
	{/if}
</section>

<section class="section">
	<h2>Connected to {data.org.name}</h2>
	<p class="max-w-2xl">
		The apps that members let in, whoever made them. That includes the programs that members
		connected over MCP.
	</p>
	{#if data.grants.length > 0}
		<ul class="rows">
			{#each data.grants as grant (grant.id)}
				<li class="flex-nowrap!">
					<div class="grid min-w-0 flex-1 leading-snug wrap-anywhere">
						<span>
							<strong class="font-semibold">{grant.app}</strong>
							for {grant.member}
						</span>
						<span class="text-sm">{describeScopes(grant.scopes)}</span>
						<span class="text-sm text-faded">
							Connected on {day.format(grant.createdAt)} ·
							{grant.lastUsedAt ? `last used on ${day.format(grant.lastUsedAt)}` : 'never used'}
						</span>
					</div>
					<ActionMenu
						label="Actions for {grant.app} of {grant.member}"
						title={grant.app}
						actions={[
							{
								icon: Unplug,
								label: 'Disconnect',
								danger: true,
								run: () => {
									revoked = grant;
									revoking = true;
								}
							}
						]}
					/>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="rounded-xl border border-line bg-field px-4 py-8 text-center">No app is connected.</p>
	{/if}
</section>

<ConfirmDialog
	title="Delete OAuth app"
	confirm="Delete"
	action="?/delete"
	done="OAuth app deleted"
	fields={{ id: deleted.id }}
	bind:open={deleting}
>
	<strong>{deleted.name}</strong> stops working immediately, for everyone who connected it and in every
	organization. This can't be undone.
</ConfirmDialog>

<ConfirmDialog
	title="Disconnect app"
	confirm="Disconnect"
	action="?/revoke"
	done="App disconnected"
	fields={{ id: revoked.id }}
	bind:open={revoking}
>
	<strong>{revoked.app}</strong> can't use {data.org.name} in the name of {revoked.member} any more. They
	can connect it again.
</ConfirmDialog>
