<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import AppShell from '#lib/components/AppShell.svelte';
	import Checkbox from '#lib/components/Checkbox.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import RadioGroup from '#lib/components/RadioGroup.svelte';
	import Select from '#lib/components/Select.svelte';
	import { providerNames } from '#lib/email-providers.ts';
	import { retentionPeriods } from '#lib/retention-periods.ts';
	import { locationCredits } from '#lib/location-sources.ts';
	import { saving } from '#lib/saving.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let signupMode = $state(untrack(() => data.settings.signupMode));
	let signupDomains = $state(untrack(() => data.settings.signupDomains.join(', ')));
	let allowCreation = $state(untrack(() => data.settings.allowOrganizationCreation));
	let showGravatars = $state(untrack(() => data.settings.showGravatars));

	let siteIcons = $state<string>(untrack(() => data.settings.siteIcons));
	const iconOptions = [
		{ value: 'duckduckgo', label: 'DuckDuckGo' },
		{ value: 'google', label: 'Google' },
		{ value: 'none', label: "Nowhere, don't show icons" }
	];

	let locationSource = $state<string>(untrack(() => data.settings.locationSource));
	let accountId = $state(untrack(() => data.locations.maxmindAccountId ?? ''));
	let licenseKey = $state('');
	const locationOptions = [
		{ value: 'dbip', label: 'DB-IP' },
		{ value: 'maxmind', label: 'MaxMind GeoLite' },
		{ value: 'none', label: "Nowhere, don't find out locations" }
	];
	let locationsChanged = $derived(
		locationSource !== data.settings.locationSource ||
			(locationSource === 'maxmind' &&
				(accountId !== (data.locations.maxmindAccountId ?? '') || licenseKey !== ''))
	);

	const keepOptions = [
		{ value: 'forever', label: 'Until their link is deleted' },
		...retentionPeriods.map((days) => ({ value: String(days), label: `For ${days} days` }))
	];
	let kept = $derived(String(data.settings.clickRetentionDays ?? 'forever'));
	let keep = $state(untrack(() => kept));
	let cfZoneId = $state(untrack(() => data.cloudflareSaas.zoneId ?? ''));
	let cfApiToken = $state('');
	let cfCnameTarget = $state(untrack(() => data.cloudflareSaas.cnameTarget ?? ''));
	let cfChanged = $derived(
		cfZoneId !== (data.cloudflareSaas.zoneId ?? '') ||
			cfApiToken !== '' ||
			cfCnameTarget !== (data.cloudflareSaas.cnameTarget ?? '')
	);
	let newAdmin = $state(untrack(() => form?.email ?? ''));

	// A section's button stands out once there is something in that section to save.
	let settingsChanged = $derived(
		signupMode !== data.settings.signupMode ||
			(signupMode === 'domains' && signupDomains !== data.settings.signupDomains.join(', ')) ||
			allowCreation !== data.settings.allowOrganizationCreation ||
			showGravatars !== data.settings.showGravatars
	);

	let deletesClicks = $derived(
		keep !== 'forever' && (kept === 'forever' || Number(keep) < Number(kept))
	);
</script>

<svelte:head>
	<title>Instance settings · bub</title>
</svelte:head>

<AppShell>
	<div class="title"><h1>Instance settings</h1></div>

	<form
		class="form max-w-xl"
		method="post"
		action="?/save"
		{@attach saving(
			'Settings saved',
			() => (signupDomains = data.settings.signupDomains.join(', '))
		)}
	>
		<RadioGroup
			legend="Who can sign up"
			name="signupMode"
			bind:value={signupMode}
			options={[
				{ value: 'open', label: 'Everyone' },
				{ value: 'invite', label: 'Only people with an invitation' },
				{ value: 'domains', label: 'People with an invitation or an address at certain domains' }
			]}
		/>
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
					<small class="hint block">
						Until email is on, addresses aren't verified, so anyone who knows a domain can sign up
						with it
					</small>
				{/if}
			</label>
		{/if}
		<Checkbox name="allowOrganizationCreation" bind:checked={allowCreation}>
			Let everyone create organizations
			<small class="hint block">When off, only administrators can</small>
		</Checkbox>
		<Checkbox name="showGravatars" bind:checked={showGravatars}>
			Show profile pictures from Gravatar
			<small class="hint block">
				When on, bub sends gravatar.com hashes of people's email addresses. Their browsers don't
				contact it.
			</small>
		</Checkbox>
		<p class="error" role="alert">{form?.settingsMessage ?? ''}</p>
		<button class={['button', !settingsChanged && 'quiet']}>Save settings</button>
	</form>

	<form
		class="form apart max-w-xl"
		method="post"
		action="?/icons"
		{@attach saving('Site icons saved')}
	>
		<h2>Site icons</h2>
		<div class="grid gap-1">
			<label class="field">
				Get icons from
				<Select name="source" options={iconOptions} bind:value={siteIcons} />
			</label>
			<small class="hint">
				People's browsers send the service the domains that links lead to and that clicks came from
			</small>
		</div>
		<p class="error" role="alert">{form?.iconsMessage ?? ''}</p>
		<button class={['button', siteIcons === data.settings.siteIcons && 'quiet']}>
			Save site icons
		</button>
	</form>

	<form
		class="form apart max-w-xl"
		method="post"
		action="?/locations"
		{@attach saving('Locations saved', () => (licenseKey = ''))}
	>
		<h2>Locations</h2>
		<div class="grid gap-1">
			<label class="field">
				Find out where clicks come from with
				<Select name="source" options={locationOptions} bind:value={locationSource} />
			</label>
			<small class="hint">
				{#if locationSource === 'none'}
					Analytics then don't show locations, and new clicks are counted without one
				{:else}
					bub downloads a database of about 125 MB and looks up addresses in there, so it sends
					nobody's address anywhere
				{/if}
			</small>
		</div>
		{#if locationSource === 'maxmind'}
			<label class="field">
				Account ID
				<input
					name="accountId"
					bind:value={accountId}
					inputmode="numeric"
					autocomplete="off"
					required
				/>
			</label>
			<label class="field">
				License key
				<input
					type="password"
					name="licenseKey"
					bind:value={licenseKey}
					placeholder={data.locations.maxmindAccountId ? 'Saved' : ''}
					autocomplete="off"
					required={!data.locations.maxmindAccountId}
				/>
				<small class="hint block">
					Both are free with a
					<a href="https://www.maxmind.com/en/geolite-free-ip-geolocation-data">GeoLite account</a>
				</small>
			</label>
		{/if}
		{#if data.settings.locationSource !== 'none'}
			<p class="text-sm text-faded">
				{#if data.locations.inUse}
					In use: {locationCredits[data.locations.inUse.source].name}, from {data.locations.inUse.builtAt
						.toISOString()
						.slice(0, 10)}.
				{:else if !data.locations.problem}
					The database is being downloaded. Until then, locations are unknown.
				{/if}
				{#if data.locations.problem}
					<span class="text-signal">{data.locations.problem}</span>
					{#if data.locations.nextTry}
						bub tries again at {data.locations.nextTry.toISOString().slice(11, 16)} UTC.
					{:else}
						bub is trying again.
					{/if}
				{/if}
			</p>
		{/if}
		<p class="error" role="alert">{form?.locationsMessage ?? ''}</p>
		<button class={['button', !locationsChanged && 'quiet']}>Save locations</button>
	</form>

	<section class="form apart max-w-xl">
		<h2>Click history</h2>
		<label class="field">
			Keep clicks
			<Select name="keep" options={keepOptions} bind:value={keep} />
		</label>
		<p class="error" role="alert">{form?.clicksMessage ?? ''}</p>
		{#if deletesClicks}
			<ConfirmDialog
				title="Delete older clicks"
				action="?/clicks"
				fields={{ keep }}
				done="Click history saved"
			>
				{#snippet trigger(props)}
					<button {...props} class={['button', keep === kept && 'quiet']}>
						Save click history
					</button>
				{/snippet}
				This deletes the clicks from more than {keep} days ago on every link of this instance, now and
				from then on. Click totals drop accordingly. This can't be undone.
			</ConfirmDialog>
		{:else}
			<form method="post" action="?/clicks" {@attach saving('Click history saved')}>
				<input type="hidden" name="keep" value={keep} />
				<button class={['button', keep === kept && 'quiet']}>Save click history</button>
			</form>
		{/if}
	</section>

	<section class="section">
		<h2>Cloudflare for SaaS</h2>
		{#if data.cloudflareSaas.isOn && !data.cloudflareSaas.zoneId}
			<p class="error">
				The saved Cloudflare for SaaS settings can't be read, probably because BETTER_AUTH_SECRET
				changed. Save them again or turn it off.
			</p>
		{:else}
			<p class="max-w-xl text-sm text-faded">
				When bub only accepts traffic through Cloudflare, Cloudflare for SaaS lets organizations
				connect their own domains without Error 1014 or extra certificates on the server.
			</p>
		{/if}
		<form
			class="form max-w-xl"
			method="post"
			action="?/cloudflareSaas"
			{@attach saving('Cloudflare for SaaS saved', () => {
				cfApiToken = '';
				cfCnameTarget = data.cloudflareSaas.cnameTarget ?? '';
			})}
		>
			<label class="field">
				Zone ID
				<input
					name="zoneId"
					bind:value={cfZoneId}
					autocapitalize="none"
					autocomplete="off"
					spellcheck="false"
					required
				/>
			</label>
			<label class="field">
				API token
				<input
					type="password"
					name="apiToken"
					bind:value={cfApiToken}
					placeholder={data.cloudflareSaas.zoneId ? 'Saved' : ''}
					autocomplete="new-password"
					required={!data.cloudflareSaas.zoneId}
				/>
				<small class="hint block">
					Needs Zone → SSL and Certificates: Edit permission for this zone
				</small>
			</label>
			<label class="field">
				CNAME target
				<input
					name="cnameTarget"
					bind:value={cfCnameTarget}
					placeholder="Uses the zone's fallback origin if empty"
					autocapitalize="none"
					autocomplete="off"
					spellcheck="false"
				/>
				<small class="hint block">
					What organizations point their short domains to. Leave empty to use the fallback origin.
				</small>
			</label>
			<p class="error" role="alert">{form?.cloudflareMessage ?? ''}</p>
			<button class={['button', !cfChanged && 'quiet']}>Save Cloudflare for SaaS</button>
		</form>
		{#if data.cloudflareSaas.isOn}
			<ConfirmDialog
				title="Turn Cloudflare for SaaS off"
				action="?/cloudflareSaasOff"
				done="Cloudflare for SaaS turned off"
			>
				{#snippet trigger(props)}
					<button {...props} class="text-button error">Turn Cloudflare for SaaS off</button>
				{/snippet}
				This deletes the saved Cloudflare credentials. New domains won't be registered as custom hostnames,
				and deleted ones won't be removed from Cloudflare.
			</ConfirmDialog>
		{/if}
	</section>

	<section class="section">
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

	<section class="section">
		<h2>Administrators</h2>
		<ul class="rows wrapping">
			{#each data.admins as admin (admin.id)}
				<li>
					<div class="grid min-w-0 wrap-anywhere">
						<strong>{admin.name}</strong>
						<span class="text-faded">{admin.email}</span>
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
		<form class="form max-w-xl" method="post" action="?/add" {@attach enhance()}>
			<label class="field">
				Email of an existing account
				<input type="email" name="email" bind:value={newAdmin} autocomplete="off" required />
			</label>
			<p class="error" role="alert">{form?.message ?? ''}</p>
			<button class={['button', !newAdmin && 'quiet']}><Plus />Add administrator</button>
		</form>
	</section>
</AppShell>
