<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import AppShell from '#lib/components/AppShell.svelte';
	import { providerNames } from '#lib/email-providers.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let signupMode = $state(untrack(() => data.settings.signupMode));
	let signupDomains = $state(untrack(() => data.settings.signupDomains.join(', ')));
	let saved = $state(false);
</script>

<svelte:head>
	<title>Instance settings · bub</title>
</svelte:head>

<AppShell>
	<div class="title"><h1>Instance settings</h1></div>

	<form
		class="form narrow"
		method="post"
		action="?/save"
		{@attach enhance(() => {
			saved = false;
			return async ({ result, update }) => {
				await update({ reset: false });
				saved = result.type === 'success';
			};
		})}
	>
		<fieldset class="fieldset">
			<legend>Who can sign up</legend>
			<label class="choice">
				<input type="radio" name="signupMode" value="open" bind:group={signupMode} />
				Everyone
			</label>
			<label class="choice">
				<input type="radio" name="signupMode" value="invite" bind:group={signupMode} />
				Only people with an invitation
			</label>
			<label class="choice">
				<input type="radio" name="signupMode" value="domains" bind:group={signupMode} />
				People with an invitation or an address at certain domains
			</label>
		</fieldset>
		{#if signupMode === 'domains'}
			<label class="field">
				Email domains
				<input
					name="signupDomains"
					bind:value={signupDomains}
					placeholder="example.com, example.org"
					autocapitalize="none"
					autocomplete="off"
					spellcheck="false"
					required
				/>
				{#if !data.emailOn}
					<small>
						Until email is on, addresses aren't verified, so anyone who knows a domain can sign up
						with it
					</small>
				{/if}
			</label>
		{/if}
		<label class="choice">
			<input
				type="checkbox"
				name="allowOrganizationCreation"
				checked={data.settings.allowOrganizationCreation}
			/>
			<span>
				Let everyone create organizations
				<small>When off, only administrators can</small>
			</span>
		</label>
		<p class="error" role="alert">{form?.settingsMessage ?? ''}</p>
		<div class="submit">
			<button class="button">Save</button>
			<span role="status">{saved ? 'Saved' : ''}</span>
		</div>
	</form>

	<section>
		<h2>Email</h2>
		{#if data.emailProvider}
			<p>
				On, through {providerNames[data.emailProvider]}.
				<a href={resolve('/admin/email')}>Change</a>
			</p>
		{:else if data.emailOn}
			<p class="error">
				Not working, because the saved settings can't be read.
				<a href={resolve('/admin/email')}>Fix it</a>
			</p>
		{:else}
			<p>
				Off. bub can't verify addresses, reset passwords or send invitations.
				<a href={resolve('/admin/email')}>Set up email</a>
			</p>
		{/if}
	</section>

	<section>
		<h2>Administrators</h2>
		<ul class="rows">
			{#each data.admins as admin (admin.id)}
				<li>
					<div class="person">
						<strong>{admin.name}</strong>
						<span>{admin.email}</span>
					</div>
					{#if !admin.isSelf}
						<form method="post" action="?/remove" {@attach enhance()}>
							<input type="hidden" name="user" value={admin.id} />
							<button class="text-button" aria-label="Remove {admin.name} as administrator">
								Remove
							</button>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
		<form class="form narrow" method="post" action="?/add" {@attach enhance()}>
			<label class="field">
				Email of an existing account
				<input type="email" name="email" value={form?.email ?? ''} autocomplete="off" required />
			</label>
			<p class="error" role="alert">{form?.message ?? ''}</p>
			<button class="button">Add administrator</button>
		</form>
	</section>
</AppShell>

<style>
	section {
		display: grid;
		gap: 1.25rem;
		margin-top: 3rem;
	}

	small {
		display: block;
		color: var(--faded);
	}

	.submit {
		display: flex;
		gap: 1rem;
		align-items: center;
	}

	.person {
		display: grid;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.person strong {
		font-weight: 600;
	}

	.person span {
		color: var(--faded);
	}
</style>
