<script lang="ts">
	import FormDialog from '#lib/components/FormDialog.svelte';
	import LabelForm from '#lib/components/LabelForm.svelte';
	import LabelRow from '#lib/components/LabelRow.svelte';
	import Pagination from '#lib/components/Pagination.svelte';
	import { NO_FOLDER, NO_FOLDER_NAME } from '#lib/labels.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let adding = $state(false);
</script>

<svelte:head>
	<title>Folders · bub</title>
</svelte:head>

<div class="title">
	<h1>Folders</h1>
	{#if data.org.canEdit}
		<FormDialog title="New folder" short="New" bind:open={adding}>
			<LabelForm
				kind="folder"
				onsaved={() => {
					adding = false;
					toast('Folder created');
				}}
			/>
		</FormDialog>
	{/if}
</div>

<ul class="rows">
	{#if data.paging.page === 1}
		<LabelRow
			kind="folder"
			org={data.org.slug}
			label={{ id: NO_FOLDER, name: NO_FOLDER_NAME, links: data.uncategorized }}
			hint="Links without a folder"
		/>
	{/if}
	{#each data.folders as folder (folder.id)}
		<LabelRow kind="folder" org={data.org.slug} label={folder} canEdit={data.org.canEdit} />
	{/each}
</ul>
{#if data.paging.count > 0}<Pagination {...data.paging} noun="folder" />{/if}
