<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import Drawer from '#lib/components/Drawer.svelte';
	import QrCodeForm from '#lib/components/QrCodeForm.svelte';
	import { shortUrl } from '#lib/short-url.ts';

	let {
		open = $bindable(false),
		address,
		icon,
		trigger
	}: {
		open?: boolean;
		/** The one the code leads to. */
		address: { hostname: string; path: string };
		/** The address of the organization's icon, if it has one. */
		icon?: string;
		trigger?: Snippet<[Record<string, unknown>]>;
	} = $props();
</script>

<Drawer title="QR code" bind:open {trigger}>
	<QrCodeForm
		url={shortUrl(page.url.origin, address.hostname, address.path)}
		name="{address.hostname}/{address.path}"
		{icon}
	/>
</Drawer>
