<script lang="ts">
	import LinkForm from '#lib/components/LinkForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let name = $derived(`${data.link.hostname}/${data.link.paths[0]}`);
	let total = $derived(data.clicks.reduce((sum, row) => sum + row.count, 0));
	let initial = $derived(
		form?.values ?? { ...data.link, paths: data.link.paths.map((path) => `/${path}`) }
	);
</script>

<svelte:head>
	<title>{name} · bub</title>
</svelte:head>

<div class="title"><h1>{name}</h1></div>

{#if data.org.canEdit}
	<LinkForm action="?/save" submit="Save" message={form?.message} {initial} />
{:else}
	<p class="destination">{data.link.destination}</p>
{/if}

<section class="narrow">
	<h2>{total} {total === 1 ? 'click' : 'clicks'}</h2>
	<table>
		<thead>
			<tr><th scope="col">Path</th><th scope="col">Clicks</th></tr>
		</thead>
		<tbody>
			{#each data.clicks as row (row.path)}
				<tr class={{ removed: row.removed }}>
					<td>/{row.path}{row.removed ? ' (removed)' : ''}</td>
					<td>{row.count}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</section>

{#if data.org.canEdit}
	<form
		method="post"
		action="?/delete"
		onsubmit={(event) => {
			if (!confirm(`Delete ${name} and its click history?`)) event.preventDefault();
		}}
	>
		<button class="text-button error">Delete link</button>
	</form>
{/if}

<style>
	section {
		margin: 3rem 0;
	}

	table {
		width: 100%;
		margin-top: 0.5rem;
		border-collapse: collapse;
	}

	th,
	td {
		padding: 0.55rem 0;
		border-bottom: 1px solid var(--line);
		text-align: left;
		overflow-wrap: anywhere;
	}

	th {
		font-weight: 500;
		color: var(--faded);
	}

	th:last-child,
	td:last-child {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	.removed {
		color: var(--faded);
	}

	.destination {
		overflow-wrap: anywhere;
	}
</style>
