<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Globe from '@lucide/svelte/icons/globe';
	import Link from '@lucide/svelte/icons/link';
	import { resolve } from '$app/paths';
	import Analytics from '#lib/components/Analytics.svelte';
	import type { Filter } from '#lib/components/LinkFilter.svelte';
	import type { PageProps } from './$types';

	let { data, params }: PageProps = $props();

	const selected = (key: string) =>
		data.analytics.filters.find((filter) => filter.key === key)?.value ?? '';
	let link = $derived(selected('link'));

	let filters = $derived(
		(
			[
				{
					key: 'link',
					label: 'Link',
					icon: Link,
					placeholder: 'Search links',
					selected: link,
					options: data.links
				},
				{
					key: 'domain',
					label: 'Domain',
					icon: Globe,
					placeholder: 'Search domains',
					selected: selected('domain'),
					options: data.domains.map(({ hostname }) => ({ value: hostname, label: hostname }))
				}
			] satisfies Filter[]
		)
			// With a single option, there is nothing to tell apart.
			.filter(({ options, selected }) => options.length > 1 || selected)
	);
</script>

<svelte:head>
	<title>Analytics · bub</title>
</svelte:head>

<Analytics analytics={data.analytics} base={resolve('/o/[org]/analytics', params)} {filters}>
	{#snippet heading()}<h1>Analytics</h1>{/snippet}
	{#snippet aside()}
		<a
			class="tap inline-flex flex-none items-center gap-1 text-sm text-faded no-underline hover:text-ink"
			href={resolve('/o/[org]/links/[link]', { ...params, link })}
		>
			Open link<ArrowRight class="size-4" />
		</a>
	{/snippet}
</Analytics>
