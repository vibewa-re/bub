<script lang="ts">
	import Link from '@lucide/svelte/icons/link';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import Badge from '#lib/components/Badge.svelte';
	import FormDialog from '#lib/components/FormDialog.svelte';
	import Pagination from '#lib/components/Pagination.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// Emptied when the dialog opens or closes, so an old error doesn't come back.
	let message = $derived(form?.message);
</script>

<svelte:head>
	<title>Domains · bub</title>
</svelte:head>

<div class="title">
	<h1>Domains</h1>
	{#if data.org.canAdmin}
		<FormDialog title="Add domain" onOpenChange={() => (message = undefined)}>
			<form class="form" method="post" {@attach enhance()}>
				<label class="field">
					Domain
					<input
						name="hostname"
						value={form?.hostname ?? ''}
						placeholder="go.example.com"
						autocapitalize="none"
						autocomplete="off"
						spellcheck="false"
						required
					/>
				</label>
				<p class="error" role="alert">{message ?? ''}</p>
				<button class="button">Add domain</button>
			</form>
		</FormDialog>
	{/if}
</div>

{#if data.domains.length > 0}
	<ul class="rows">
		{#each data.domains as domain (domain.id)}
			<li>
				{#if data.org.canAdmin}
					<a
						class="name"
						href={resolve('/o/[org]/domains/[domain]', { org: data.org.slug, domain: domain.id })}
					>
						{domain.hostname}
					</a>
				{:else}
					<span class="name">{domain.hostname}</span>
				{/if}
				{#if domain.verified}
					<Badge icon={Link} count={domain.links} label={domain.links === 1 ? 'link' : 'links'} />
				{:else}
					<span class="badge text-yellow"><TriangleAlert />Not verified</span>
				{/if}
			</li>
		{/each}
	</ul>
	<Pagination {...data.paging} noun="domain" />
{:else}
	<p>No domains yet.</p>
{/if}
