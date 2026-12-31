<script lang="ts">
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import CopyField from '#lib/components/CopyField.svelte';
	import type { ReachStatus } from '#lib/server/reach.ts';

	type DnsRecord = { name: string; value: string };

	let {
		ownership,
		verified,
		address,
		cloudflareSaas,
		cloudflareRegistered,
		leadsHere,
		cloudflareZone,
		link,
		message
	}: {
		/** The record that proves ownership. */
		ownership: DnsRecord;
		/** Whether that record has been found. */
		verified: boolean;
		/** The record that sends visitors here, or null when bub runs on localhost. */
		address: (DnsRecord & { type: string }) | null;
		/** Whether this instance manages custom domains through Cloudflare for SaaS. */
		cloudflareSaas: boolean;
		/** Whether this domain has been registered as a Cloudflare custom hostname. */
		cloudflareRegistered: boolean;
		leadsHere: Promise<ReachStatus>;
		/** The domain to open in Cloudflare, or null when its DNS is managed elsewhere. */
		cloudflareZone: Promise<string | null>;
		link: string;
		message?: string;
	} = $props();

	let submitting = $state(false);
	let probing = $state(true);
	/** The latest answer, which stays on screen while bub checks again. */
	let status = $state<ReachStatus | null>(null);
	let zone = $state<string | null>(null);

	let reached = $derived(status === 'ok');
	let needsRegistration = $derived(verified && cloudflareSaas && !cloudflareRegistered);

	$effect(() => {
		let current = true;
		probing = true;
		void leadsHere.then((answer) => {
			if (!current) return;
			status = answer;
			probing = false;
		});
		return () => (current = false);
	});

	$effect(() => {
		void cloudflareZone.then((answer) => (zone = answer));
	});
</script>

{#snippet heading(title: string, confirmed: boolean)}
	<div class="flex flex-wrap items-center gap-x-4 gap-y-1">
		<h2>{title}</h2>
		<span class="inline-flex items-center gap-1.5 font-semibold text-green" role="status">
			{#if confirmed}
				<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
					<circle cx="10" cy="10" r="10" fill="currentColor" />
					<path d="m5.5 10.5 3 3 6-6.5" class="fill-none stroke-surface stroke-2" />
				</svg>
				Confirmed
			{/if}
		</span>
	</div>
{/snippet}

{#snippet fields(type: string, record: DnsRecord, confirmed: boolean)}
	{#if !confirmed}
		<p class="wrap-anywhere">Add this {type} record to the domain's DNS.</p>
	{/if}
	<div class="field">
		Name
		<CopyField value={record.name} label="Name of the {type} record" muted={confirmed} />
	</div>
	<div class="field">
		Value
		<CopyField value={record.value} label="Value of the {type} record" muted={confirmed} />
	</div>
{/snippet}

<form
	class="max-w-xl"
	method="post"
	action="?/verify"
	{@attach enhance(() => {
		submitting = true;
		return async ({ result, update }) => {
			// Resetting the form would empty the fields with the records.
			await update({ reset: false });
			// SvelteKit only reloads after a success, but the other record may have changed too.
			if (result.type === 'failure') await invalidateAll();
			submitting = false;
		};
	})}
>
	<section class="form mb-6 sm:mb-8">
		{@render heading('Prove that you own it', verified)}
		{@render fields('TXT', ownership, verified)}
		{#if !verified || needsRegistration}
			<p class="error wrap-anywhere" role="alert">{message ?? ''}</p>
		{/if}
	</section>
	<section class="form mb-6 sm:mb-8">
		{@render heading('Send visitors to bub', reached)}
		{#if address}
			{@render fields(address.type, address, reached)}
			{#if address.type === 'CNAME' && !reached}
				{#if cloudflareSaas}
					{#if zone}
						<small class="hint">
							In Cloudflare, start with Proxy status set to DNS only until the certificate is ready.
						</small>
					{/if}
					{#if !verified}
						<small class="hint">
							Once ownership is confirmed above, bub registers this domain with Cloudflare
							automatically.
						</small>
					{/if}
				{:else}
					{#if zone}
						<small class="hint">
							In Cloudflare, set Proxy status to DNS only so bub can issue a certificate for this
							domain.
						</small>
					{/if}
					<small class="hint">
						If your DNS provider doesn't allow a CNAME here, add an A record with the IP address of
						{address.value} instead.
					</small>
				{/if}
			{/if}
		{:else}
			<p class="wrap-anywhere">
				This bub runs on localhost, so a domain can't lead visitors to it. That works once bub has a
				public address.
			</p>
		{/if}
		<p
			class={[
				'wrap-anywhere',
				!probing &&
					(status === 'cloudflare-1014' ||
						status === 'cloudflare-1000' ||
						status === 'cloudflare-ssl') &&
					'error'
			]}
			role="status"
		>
			{#if probing}
				Checking whether {link} leads here…
			{:else if status === 'ok'}
				{link} leads here.
			{:else if status === 'cloudflare-1014'}
				{#if cloudflareSaas && !verified}
					Cloudflare blocked {link} with Error 1014 (CNAME Cross-User Banned). Confirm ownership above
					first so bub can register this domain with Cloudflare.
				{:else if needsRegistration}
					Cloudflare blocked {link} with Error 1014 (CNAME Cross-User Banned). Choose Check again to register
					this domain with Cloudflare.
				{:else}
					Cloudflare blocked {link} with Error 1014 (CNAME Cross-User Banned). {address?.value ??
						'This instance'} is proxied through another Cloudflare account. Ask an administrator to set
					an unproxied DOMAIN_TARGET or turn on Cloudflare for SaaS.
				{/if}
			{:else if status === 'cloudflare-1000'}
				Cloudflare blocked {link} with Error 1000 (DNS points to prohibited IP). Point this domain to
				the server's own address or use a CNAME instead of a Cloudflare IP.
			{:else if status === 'cloudflare-ssl'}
				Cloudflare couldn't connect to bub over HTTPS (SSL error). Set Proxy status to DNS only in
				Cloudflare so bub can issue a certificate.
			{:else}
				{link} doesn't lead here yet. New records can take a while to show up.
			{/if}
		</p>
	</section>
	{#if !verified || status !== 'ok' || needsRegistration}
		<div class="actions">
			<button
				class={['button', verified && !needsRegistration && 'quiet']}
				disabled={submitting || probing}
			>
				{submitting || probing ? 'Checking…' : 'Check again'}
			</button>
			{#if zone && (!verified || address)}
				<a
					class="button quiet"
					href="https://dash.cloudflare.com/?to=/:account/{zone}/dns/records"
					target="_blank"
					rel="noreferrer"
				>
					Open in Cloudflare<ExternalLink />
				</a>
			{/if}
		</div>
	{/if}
</form>
