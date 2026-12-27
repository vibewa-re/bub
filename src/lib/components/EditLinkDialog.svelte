<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import Drawer from '#lib/components/Drawer.svelte';
	import LinkForm from '#lib/components/LinkForm.svelte';
	import type { LinkOptions } from '#lib/link-options.ts';
	import { toast } from '#lib/toasts.svelte.ts';

	let {
		open = $bindable(false),
		address,
		link
	}: {
		open?: boolean;
		/** The page of the link, which has the action that saves it. */
		address: string;
		link: { hostname: string; destination: string; paths: string[] } & LinkOptions;
	} = $props();
</script>

<Drawer title="Edit link" bind:open>
	<LinkForm
		action="{address}?/save"
		submit="Save changes"
		hostname={link.hostname}
		initial={{ ...link, paths: link.paths.map((path) => path || '/') }}
		onsaved={async () => {
			await refreshAll();
			open = false;
			toast('Link saved');
		}}
	/>
</Drawer>
