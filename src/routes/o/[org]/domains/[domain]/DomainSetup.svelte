<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import CopyField from '#lib/components/CopyField.svelte';

	type DnsRecord = { name: string; value: string };

	let {
		ownership,
		verified,
		address,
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
		leadsHere: Promise<boolean>;
		/** The domain to open in Cloudflare, or null when its DNS is managed elsewhere. */
		cloudflareZone: Promise<string | null>;
		link: string;
		message?: string;
	} = $props();

	let submitting = $state(false);
	let probing = $state(true);
	/** The latest answer, which stays on screen while bub checks again. */
	let reached = $state<boolean | null>(null);
	let zone = $state<string | null>(null);

	$effect(() => {
		let current = true;
		probing = true;
		void leadsHere.then((answer) => {
			if (!current) return;
			reached = answer;
			probing = false;
		});
		return () => (current = false);
	});

	$effect(() => {
		void cloudflareZone.then((answer) => (zone = answer));
	});
</script>

{#snippet heading(title: string, confirmed: boolean)}
	<div class="heading">
		<h2>{title}</h2>
		<span class="confirmed" role="status">
			{#if confirmed}
				<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
					<circle cx="10" cy="10" r="10" fill="currentColor" />
					<path d="m5.5 10.5 3 3 6-6.5" fill="none" stroke="var(--surface)" stroke-width="2.2" />
				</svg>
				Confirmed
			{/if}
		</span>
	</div>
{/snippet}

{#snippet fields(type: string, record: DnsRecord, confirmed: boolean)}
	{#if !confirmed}
		<p>Add this {type} record to the domain's DNS.</p>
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
	class="narrow"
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
	<section class="form">
		{@render heading('Prove that you own it', verified)}
		{@render fields('TXT', ownership, verified)}
		{#if !verified}
			<p class="error" role="alert">{message ?? ''}</p>
		{/if}
	</section>
	<section class="form">
		{@render heading('Send visitors to bub', reached === true)}
		{#if address}
			{@render fields(address.type, address, reached === true)}
			{#if address.type === 'CNAME' && !reached}
				<small>
					If your DNS provider doesn't allow a CNAME here, add an A record with the IP address of
					{address.value} instead.
				</small>
			{/if}
		{:else}
			<p>
				This bub runs on localhost, so a domain can't lead visitors to it. That works once bub has a
				public address.
			</p>
		{/if}
		<p role="status">
			{#if probing}
				Checking whether {link} leads here…
			{:else if reached}
				{link} leads here.
			{:else}
				{link} doesn't lead here yet. New records can take a while to show up.
			{/if}
		</p>
	</section>
	{#if !verified || reached === false}
		<div class="actions">
			<button class="button" disabled={submitting || probing}>
				{submitting || probing ? 'Checking…' : 'Check again'}
			</button>
			{#if zone && (!verified || address)}
				<a
					class="button"
					href="https://dash.cloudflare.com/?to=/:account/{zone}/dns/records"
					target="_blank"
					rel="noreferrer"
				>
					Open in Cloudflare
				</a>
			{/if}
		</div>
	{/if}
</form>

<style>
	section {
		margin-bottom: 2.5rem;
	}

	.heading {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1rem;
		align-items: center;
	}

	.confirmed {
		display: inline-flex;
		gap: 0.4rem;
		align-items: center;
		font-weight: 600;
		color: var(--success);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 1rem;
	}

	small {
		color: var(--faded);
	}

	p {
		overflow-wrap: anywhere;
	}
</style>
