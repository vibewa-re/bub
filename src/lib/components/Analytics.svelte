<script lang="ts">
	import ArrowDown from '@lucide/svelte/icons/arrow-down-right';
	import ArrowUp from '@lucide/svelte/icons/arrow-up-right';
	import MousePointerClick from '@lucide/svelte/icons/mouse-pointer-click';
	import X from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		analyticsParameters,
		count,
		type AnalyticsTable,
		type FilterKey
	} from '#lib/analytics.ts';
	import ClickChart from '#lib/components/ClickChart.svelte';
	import ClickTable from '#lib/components/ClickTable.svelte';
	import LinkFilter, { type Filter } from '#lib/components/LinkFilter.svelte';
	import { locationCredits } from '#lib/location-sources.ts';
	import Select from '#lib/components/Select.svelte';
	import type { Analytics } from '#lib/server/analytics.ts';

	let {
		analytics,
		base,
		heading,
		filters = [],
		aside
	}: {
		analytics: Analytics;
		/** The resolved address of the page this is on. */
		base: string;
		heading: Snippet;
		/** What to choose from in a menu. Everything else can be chosen in the tables. */
		filters?: Filter[];
		/** Next to the heading of the links. */
		aside?: Snippet;
	} = $props();

	const names: Record<FilterKey, string> = {
		link: 'Link',
		domain: 'Domain',
		path: 'Path',
		source: 'Source',
		utm_campaign: 'Campaign',
		utm_source: 'UTM source',
		utm_medium: 'Medium',
		utm_term: 'Term',
		utm_content: 'Content',
		browser: 'Browser',
		os: 'OS',
		device: 'Size',
		country: 'Country',
		region: 'Region',
		city: 'City'
	};

	/** The address of this page with some parameters changed, or left out if null. */
	function addressWith(changes: Partial<Record<FilterKey | 'period', string | null>>): string {
		const replaced: string[] = Object.keys(changes);
		// Paths belong to a link, so they make no sense for another one.
		if ('link' in changes) replaced.push('path');
		const query = new URLSearchParams([
			...[...page.url.searchParams].filter(
				([name]) => analyticsParameters.includes(name) && !replaced.includes(name)
			),
			...Object.entries(changes).filter((change): change is [string, string] => change[1] !== null)
		]);
		return query.size > 0 ? `${base}?${query}` : base;
	}

	const toggled = (key: FilterKey, value: string) => {
		const on = analytics.filters.some((filter) => filter.key === key && filter.value === value);
		return addressWith({ [key]: on ? null : value });
	};

	const show = (address: string) =>
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- `base` is resolved
		void goto(address, { reset: false });

	let credit = $derived(analytics.locations && locationCredits[analytics.locations]);
	let change = $derived(analytics.change);
	const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 0 });
	const oneDecimal = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });

	/** A group with a single table, which is most of them. */
	const group = (key: FilterKey, label: string, noun: string, table: AnalyticsTable) => ({
		label,
		tabs: [{ key, label, noun, table }]
	});

	const noCampaigns =
		'No campaigns in this period. Add utm_campaign and the like to a short link or its destination.';
</script>

{#snippet stat(label: string, value: string, extra?: Snippet)}
	<div class="min-w-0">
		<dt class="text-sm text-faded">{label}</dt>
		<dd class="flex flex-wrap items-baseline gap-x-2">
			<span class="text-3xl leading-tight font-semibold tracking-tight tabular-nums sm:text-4xl">
				{value}
			</span>
			{@render extra?.()}
		</dd>
	</div>
{/snippet}

{#snippet changed()}
	{#if change !== null}
		<span
			class={[
				'inline-flex items-center gap-0.5 text-sm font-medium tabular-nums',
				change > 0 ? 'text-green' : change < 0 ? 'text-red' : 'text-faded'
			]}
			title="Compared to the same time before"
		>
			{#if change > 0}<ArrowUp class="size-4" /><span class="sr-only">Up</span>
			{:else if change < 0}<ArrowDown class="size-4" /><span class="sr-only">Down</span>{/if}
			{percent.format(Math.abs(change))}
		</span>
	{/if}
{/snippet}

<div class="mb-3 flex flex-wrap items-center gap-2 sm:mb-5 sm:gap-2.5">
	<div class="mr-auto min-w-0">{@render heading()}</div>
	{#if analytics.clicked}
		{#if filters.length > 0}
			<LinkFilter
				title="Filter clicks"
				{filters}
				onselect={(key: string, value: string) => show(addressWith({ [key]: value || null }))}
			/>
		{/if}
		<Select
			name="period"
			label="Period"
			class="button quiet justify-between"
			options={analytics.periods}
			bind:value={() => analytics.period, (period) => show(addressWith({ period: period || null }))}
		/>
	{/if}
</div>

{#if !analytics.clicked}
	<div
		class="grid min-h-64 place-content-center justify-items-center gap-2 rounded-xl border border-line bg-field px-4 py-8 text-center"
	>
		<MousePointerClick class="size-8 text-faded" />
		<p class="text-lg font-semibold">No clicks yet</p>
		<p class="text-faded">They show up here as soon as someone opens a short link.</p>
	</div>
{:else}
	{#if analytics.filters.length > 0}
		<ul class="mb-3 flex flex-wrap gap-2" aria-label="Filters">
			{#each analytics.filters as { key, label } (key)}
				<li class="max-w-full">
					<!-- eslint-disable svelte/no-navigation-without-resolve -- `base` is resolved -->
					<a
						class="tap inline-flex max-w-full items-center gap-2 rounded-full border border-line bg-muted px-3 py-1 text-sm no-underline hover:border-field-line"
						href={addressWith({ [key]: null })}
						aria-label="Stop filtering by {names[key]}: {label}"
						data-sveltekit-reset="false"
					>
						<span class="flex-none text-faded">{names[key]}</span>
						<span class="truncate">{label}</span>
						<X class="size-4 flex-none text-faded" />
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</li>
			{/each}
		</ul>
	{/if}

	<section class="mb-3 rounded-xl border border-line bg-field p-3 sm:mb-4 sm:p-5">
		<h2 class="sr-only">Clicks</h2>
		<dl class="mb-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:mb-6 sm:flex sm:flex-wrap sm:gap-x-12">
			{@render stat('Clicks', count.format(analytics.total), changed)}
			{@render stat(
				`Clicks per ${analytics.average.per}`,
				oneDecimal.format(analytics.average.clicks)
			)}
			{#if analytics.linksClicked !== null}
				{@render stat('Links clicked', count.format(analytics.linksClicked))}
			{/if}
			{#if analytics.bots !== null}
				{@render stat('Bots left out', count.format(analytics.bots))}
			{/if}
		</dl>
		{#if analytics.total > 0}
			<ClickChart unit={analytics.unit} points={analytics.points} />
		{:else}
			<p class="grid h-64 place-content-center text-center text-faded sm:h-80">
				No clicks {analytics.filters.length > 0 ? 'match these filters ' : ''}in this period
			</p>
		{/if}
	</section>

	<div class="grid gap-3 sm:gap-4 lg:grid-cols-2">
		{#if analytics.links}
			<ClickTable
				groups={[group('link', 'Links', 'Short link', analytics.links)]}
				total={analytics.total}
				href={toggled}
			/>
		{:else if analytics.paths}
			<ClickTable
				groups={[group('path', 'Paths', 'Path', analytics.paths)]}
				total={analytics.total}
				href={toggled}
				{aside}
			/>
		{/if}
		<ClickTable
			groups={[
				group('source', 'Sources', 'Came from', analytics.tables.source),
				{
					label: 'Campaigns',
					tabs: (
						['utm_campaign', 'utm_source', 'utm_medium', 'utm_term', 'utm_content'] as const
					).map((key) => ({
						key,
						label: key === 'utm_source' ? 'Source' : names[key],
						noun: names[key],
						table: analytics.tables[key],
						empty: noCampaigns
					}))
				}
			]}
			total={analytics.total}
			href={toggled}
		/>
		{#if analytics.locations}
			{#snippet map()}
				{#await import('#lib/components/ClickMap.svelte')}
					<p class="m-auto py-8 text-faded">Loading…</p>
				{:then { default: ClickMap }}
					<ClickMap
						rows={analytics.tables.country.rows}
						href={(country: string) => toggled('country', country)}
					/>
				{:catch}
					<p class="m-auto py-8 text-faded">The map couldn't be loaded</p>
				{/await}
			{/snippet}
			<ClickTable
				groups={[
					{
						label: 'Locations',
						tabs: [
							{
								key: 'country',
								label: 'Countries',
								noun: 'Country',
								table: analytics.tables.country
							},
							{ key: 'region', label: 'Regions', noun: 'Region', table: analytics.tables.region },
							{ key: 'city', label: 'Cities', noun: 'City', table: analytics.tables.city },
							{
								key: 'country',
								label: 'Map',
								noun: 'Country',
								table: analytics.tables.country,
								content: map
							}
						]
					}
				]}
				total={analytics.total}
				href={toggled}
			/>
		{/if}
		<div class={['grid min-w-0', !analytics.locations && 'lg:col-span-2']}>
			<ClickTable
				groups={[
					group('browser', 'Browsers', 'Browser', analytics.tables.browser),
					group('os', 'OS', 'Operating system', analytics.tables.os),
					group('device', 'Display sizes', 'Size', analytics.tables.device)
				]}
				total={analytics.total}
				href={toggled}
			/>
		</div>
	</div>
	<p class="mt-3 text-center text-sm text-faded">
		Times are in UTC.
		{#if credit}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- another site -->
			<a href={credit.url} target="_blank" rel="noreferrer">{credit.text}</a>.
		{/if}
	</p>
{/if}
