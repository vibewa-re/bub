<script lang="ts">
	import { untrack } from 'svelte';
	import LinkForm from '#lib/components/LinkForm.svelte';
	import Select from '#lib/components/Select.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let domain = $state(untrack(() => form?.values.domain || data.domains[0].id));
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
			<Select
				name="domain"
				bind:value={domain}
				options={data.domains.map(({ id, hostname }) => ({ value: id, label: hostname }))}
			/>
		</label>
	{/snippet}
</LinkForm>
