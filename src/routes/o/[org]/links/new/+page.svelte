<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import LinkForm from '#lib/components/LinkForm.svelte';
	import { shortUrl } from '#lib/short-url.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form, params }: PageProps = $props();
</script>

<svelte:head>
	<title>New link · bub</title>
</svelte:head>

<div class="title"><h1>New link</h1></div>

<div class="max-w-xl">
	<LinkForm
		submit="Create link"
		message={form?.message}
		domains={data.domains}
		folders={data.folders}
		tags={data.tags}
		initial={form?.values}
		onsaved={async ({ hostname, path }: { hostname: string; path: string }) => {
			await goto(resolve('/o/[org]', params), { refreshAll: true });
			toast(`${hostname}/${path} is ready`, { copy: shortUrl(page.url.origin, hostname, path) });
		}}
	/>
</div>
