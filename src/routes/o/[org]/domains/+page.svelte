<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Domains · bub</title>
</svelte:head>

<div class="title"><h1>Domains</h1></div>

{#if data.domains.length > 0}
	<ul>
		{#each data.domains as domain (domain.id)}
			<li>
				{#if data.org.canAdmin}
					<a href={resolve('/o/[org]/domains/[domain]', { org: data.org.slug, domain: domain.id })}>
						{domain.hostname}
					</a>
				{:else}
					<span class="hostname">{domain.hostname}</span>
				{/if}
				{#if domain.verified}
					<span>{domain.links} {domain.links === 1 ? 'link' : 'links'}</span>
				{:else}
					<span>Not verified</span>
				{/if}
			</li>
		{/each}
	</ul>
{/if}

{#if data.org.canAdmin}
	<form class="form narrow" method="post" {@attach enhance()}>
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
			<small>Point its DNS at this server</small>
		</label>
		<p class="error" role="alert">{form?.message ?? ''}</p>
		<button class="button">Add domain</button>
	</form>
{:else if data.domains.length === 0}
	<p>No domains yet.</p>
{/if}

<style>
	ul {
		margin-bottom: 2.5rem;
		padding: 0;
		border-top: 1px solid var(--line);
		list-style: none;
	}

	li {
		display: flex;
		justify-content: space-between;
		gap: 1.5rem;
		padding: 0.9rem 0;
		border-bottom: 1px solid var(--line);
	}

	a,
	.hostname {
		font-size: 1.2rem;
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	a {
		color: var(--blue);
	}
</style>
