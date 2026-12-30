<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import Drawer from '#lib/components/Drawer.svelte';
	import LinkForm from '#lib/components/LinkForm.svelte';
	import type { Folder, Tag } from '#lib/labels.ts';
	import type { LinkAddress, LinkOptions } from '#lib/link-options.ts';
	import { toast } from '#lib/toasts.svelte.ts';

	let {
		open = $bindable(false),
		address,
		domains,
		folders,
		tags,
		link
	}: {
		open?: boolean;
		/** The page of the link, which has the action that saves it. */
		address: string;
		/** Where it and its aliases can be. */
		domains: { id: string; hostname: string }[];
		folders: Folder[];
		/** All there are to choose from. */
		tags: Tag[];
		link: {
			destination: string;
			addresses: LinkAddress[];
			folderId: string | null;
			tags: Tag[];
		} & LinkOptions;
	} = $props();
</script>

<Drawer title="Edit link" bind:open>
	<LinkForm
		action="{address}?/save"
		submit="Save changes"
		{domains}
		{folders}
		{tags}
		hostname={link.addresses[0].hostname}
		initial={{
			...link,
			domain: link.addresses[0].domainId,
			tagIds: link.tags.map(({ id }) => id),
			paths: link.addresses.map(({ domainId, path }) => ({ domain: domainId, path: path || '/' }))
		}}
		onsaved={async () => {
			await refreshAll();
			open = false;
			toast('Link saved');
		}}
	/>
</Drawer>
