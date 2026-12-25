<script lang="ts">
	import LinkForm from '#lib/components/LinkForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>New link · bub</title>
</svelte:head>

<div class="title"><h1>New link</h1></div>

<LinkForm
	submit="Create link"
	message={form?.message}
	initial={form?.values ?? { destination: '', indexable: false, paths: [] }}
>
	{#snippet before()}
		<label class="field">
			Domain
			<select name="domain">
				{#each data.domains as domain (domain.id)}
					<option value={domain.id} selected={domain.id === form?.values.domain}>
						{domain.hostname}
					</option>
				{/each}
			</select>
		</label>
	{/snippet}
</LinkForm>
