<script lang="ts">
	import FormDialog from '#lib/components/FormDialog.svelte';
	import LabelForm from '#lib/components/LabelForm.svelte';
	import LabelRow from '#lib/components/LabelRow.svelte';
	import Pagination from '#lib/components/Pagination.svelte';
	import { tagColors } from '#lib/labels.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let adding = $state(false);
</script>

<svelte:head>
	<title>Tags · bub</title>
</svelte:head>

<div class="title">
	<h1>Tags</h1>
	{#if data.org.canEdit}
		<FormDialog title="New tag" short="New" bind:open={adding}>
			<!-- Suggests another colour each time, so that tags look different without any effort. -->
			<LabelForm
				kind="tag"
				color={tagColors[data.paging.count % tagColors.length]}
				onsaved={() => {
					adding = false;
					toast('Tag created');
				}}
			/>
		</FormDialog>
	{/if}
</div>

{#if data.tags.length > 0}
	<ul class="rows">
		{#each data.tags as tag (tag.id)}
			<LabelRow kind="tag" org={data.org.slug} label={tag} canEdit={data.org.canEdit} />
		{/each}
	</ul>
	<Pagination {...data.paging} noun="tag" />
{:else}
	<p class="rounded-xl border border-line bg-field px-4 py-8 text-center">No tags yet.</p>
{/if}
