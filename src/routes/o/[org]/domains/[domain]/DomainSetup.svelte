<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import CopyField from '#lib/components/CopyField.svelte';

	type DnsRecord = { name: string; value: string };

	let {
		ownership,
		address,
		leadsHere,
		link,
		message
	}: {
		/** The record that proves ownership, or null once that is done. */
		ownership: DnsRecord | null;
		/** The record that sends visitors here, or null when bub runs on localhost. */
		address: (DnsRecord & { type: string }) | null;
		leadsHere: Promise<boolean>;
		link: string;
		message?: string;
	} = $props();

	let submitting = $state(false);
	let probing = $state(true);
	/** The latest answer, which stays on screen while bub checks again. */
	let reached = $state<boolean | null>(null);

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
</script>

{#snippet fields(record: DnsRecord)}
	<div class="field">
		Name
		<CopyField value={record.name} label="Name of the record" />
	</div>
	<div class="field">
		Value
		<CopyField value={record.value} label="Value of the record" />
	</div>
{/snippet}

{#if ownership || reached === false}
	<form
		class="narrow"
		method="post"
		action="?/verify"
		{@attach enhance(() => {
			submitting = true;
			return async ({ result, update }) => {
				await update();
				// SvelteKit only reloads after a success, but the other record may have changed too.
				if (result.type === 'failure') await invalidateAll();
				submitting = false;
			};
		})}
	>
		{#if ownership}
			<section class="form">
				<h2>Prove that you own it</h2>
				<p>Add this TXT record to the domain's DNS.</p>
				{@render fields(ownership)}
				<p class="error" role="alert">{message ?? ''}</p>
			</section>
		{/if}
		<section class="form">
			<h2>Send visitors to bub</h2>
			{#if address}
				<p>Add this {address.type} record to the domain's DNS.</p>
				{@render fields(address)}
				{#if address.type === 'CNAME'}
					<small>
						If your DNS provider doesn't allow a CNAME here, add an A record with the IP address of
						{address.value} instead.
					</small>
				{/if}
			{:else}
				<p>
					This bub runs on localhost, so a domain can't lead visitors to it. That works once bub has
					a public address.
				</p>
			{/if}
			<p role="status">
				{#if probing}
					Checking whether {link} leads here…
				{:else if reached}
					Done: {link} leads here.
				{:else}
					{link} doesn't lead here yet.
				{/if}
			</p>
		</section>
		<button class="button" disabled={submitting || probing}>
			{submitting || probing ? 'Checking…' : 'Check again'}
		</button>
	</form>
{:else}
	<p role="status">
		{reached ? `Verified, and ${link} leads here.` : `Checking whether ${link} leads here…`}
	</p>
{/if}

<style>
	section {
		margin-bottom: 2.5rem;
	}

	small {
		color: var(--faded);
	}

	p {
		overflow-wrap: anywhere;
	}
</style>
