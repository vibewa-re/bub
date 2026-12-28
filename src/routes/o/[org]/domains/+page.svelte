<script lang="ts">
	import Globe from '@lucide/svelte/icons/globe';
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
		<FormDialog title="Add domain" short="Add" onOpenChange={() => (message = undefined)}>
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
			<li class="flex-nowrap!">
				<span
					class="-mr-1 grid size-9 flex-none max-sm:hidden place-items-center rounded-lg border border-line bg-black text-faded"
				>
					<Globe class="size-5" />
				</span>
				{#if data.org.canAdmin}
					<a
						class="name min-w-0 flex-1 text-ink no-underline hover:underline"
						href={resolve('/o/[org]/domains/[domain]', { org: data.org.slug, domain: domain.id })}
					>
						{domain.hostname}
					</a>
				{:else}
					<span class="name min-w-0 flex-1">{domain.hostname}</span>
				{/if}
				{#if domain.verified}
					<span class="relative">
						<Badge
							icon={Link}
							count={domain.links}
							label={domain.links === 1 ? 'link' : 'links'}
							href={data.org.canAdmin
								? resolve('/o/[org]/domains/[domain]', { org: data.org.slug, domain: domain.id })
								: undefined}
						/>
					</span>
				{:else}
					<span class="badge text-yellow"><TriangleAlert />Not verified</span>
				{/if}
			</li>
		{/each}
	</ul>
	<Pagination {...data.paging} noun="domain" />
{:else}
	<p class="rounded-xl border border-line bg-field px-4 py-8 text-center">No domains yet.</p>
{/if}
