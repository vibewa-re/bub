<script lang="ts" module>
	import type { Snippet } from 'svelte';
	import type { AnalyticsTable, FilterKey } from '#lib/analytics.ts';

	export type ClickTab = {
		key: FilterKey;
		label: string;
		/** What a row is, as the heading of its column. */
		noun: string;
		table: AnalyticsTable;
		/** What to say without any rows. */
		empty?: string;
		/** Shown in place of the rows, such as a map of them. */
		content?: Snippet;
	};
</script>

<script lang="ts">
	import Maximize from '@lucide/svelte/icons/maximize-2';
	import { Tabs } from 'bits-ui';
	import { count, hasIcon, type AnalyticsRow } from '#lib/analytics.ts';
	import ClickIcon from '#lib/components/ClickIcon.svelte';
	import Drawer from '#lib/components/Drawer.svelte';

	let {
		groups,
		total,
		href,
		aside
	}: {
		/** One tab each. Those with several tables get a second row of tabs for them. */
		groups: { label: string; tabs: ClickTab[] }[];
		/** All clicks, which the shares are of. */
		total: number;
		/** Leads to only the clicks of a row, or to all again if they are what is shown already. */
		href: (key: FilterKey, value: string) => string;
		/** Next to the tabs. */
		aside?: Snippet;
	} = $props();

	/** How many rows fit without making the page long. The rest is in a dialog. */
	const SHOWN = 8;

	let group = $state('0');
	/** The open table of each group, by its position. */
	let opened = $state<Record<string, string>>({});
	let open = $state(false);

	const share = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 0 });
	const shareOf = (clicks: number) => {
		const part = total > 0 ? clicks / total : 0;
		return part > 0 && part < 0.005 ? '<1%' : share.format(part);
	};
</script>

{#snippet list({ key, noun, table }: ClickTab, rows: AnalyticsRow[])}
	<div class="flex justify-between gap-4 pb-1.5 text-sm text-faded">
		<span>{noun}</span><span>Clicks</span>
	</div>
	<ul class="grid grid-cols-1 gap-1">
		{#each rows as row (row.value)}
			<li>
				<!-- eslint-disable svelte/no-navigation-without-resolve -- comes from a resolved address -->
				<a
					class="group relative flex min-h-8 items-center gap-2 rounded-md px-2 py-1 no-underline hover:bg-white/5 pointer-coarse:min-h-11"
					href={href(key, row.value)}
					title={row.label}
					data-sveltekit-reset="false"
					onclick={() => (open = false)}
				>
					<!-- As long as the row's part of the most clicks in the table. -->
					<span
						class="absolute inset-y-0 left-0 rounded-md bg-blue-bright/25 group-hover:bg-blue-bright/40"
						style:width="{(row.clicks / table.rows[0].clicks) * 100}%"
						aria-hidden="true"
					></span>
					{#if hasIcon(key)}
						<ClickIcon of={key} {row} />
					{/if}
					<span class={['relative grid min-w-0 flex-1 grid-cols-1', row.removed && 'text-faded']}>
						<span class="truncate">
							{row.place?.name ?? row.label}{row.removed ? ' (removed)' : ''}
						</span>
						{#if row.place}
							<span class="truncate text-sm leading-tight text-faded">{row.place.within}</span>
						{/if}
					</span>
					<span class="relative font-semibold tabular-nums">{count.format(row.clicks)}</span>
					<span class="relative w-9 text-right text-sm text-faded tabular-nums">
						{shareOf(row.clicks)}
					</span>
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet panel(tab: ClickTab)}
	{#if tab.table.rows.length === 0}
		<p class="m-auto max-w-72 py-8 text-center text-balance text-faded">
			{tab.empty ?? 'No clicks in this period'}
		</p>
	{:else if tab.content}
		{@render tab.content()}
	{:else}
		{@render list(tab, tab.table.rows.slice(0, SHOWN))}
		{#if tab.table.rows.length > SHOWN}
			{#snippet trigger(props: Record<string, unknown>)}
				<button
					{...props}
					class="tap mt-auto inline-flex items-center gap-1.5 self-center pt-3 text-sm font-medium text-faded hover:text-ink"
					type="button"
				>
					<Maximize class="size-3.5" />Show all
				</button>
			{/snippet}
			<Drawer title={tab.label} bind:open {trigger}>
				{@render list(tab, tab.table.rows)}
				{#if tab.table.more}
					<p class="pt-3 text-center text-sm text-faded">
						Only the top {tab.table.rows.length} are listed.
					</p>
				{/if}
			</Drawer>
		{/if}
	{/if}
{/snippet}

<Tabs.Root
	bind:value={group}
	class="flex lg:min-h-72 min-w-0 flex-col rounded-xl border border-line bg-field p-3 sm:p-4"
>
	<div class="mb-3 flex items-center justify-between gap-3">
		<Tabs.List class="flex min-w-0 flex-wrap gap-x-4 gap-y-1">
			{#each groups as { label }, index (label)}
				<Tabs.Trigger
					class="tap border-b-2 border-transparent pb-0.5 font-semibold text-faded hover:text-ink data-[state=active]:border-blue-soft data-[state=active]:text-ink"
					value={String(index)}
				>
					{label}
				</Tabs.Trigger>
			{/each}
		</Tabs.List>
		{@render aside?.()}
	</div>
	{#each groups as { label, tabs }, index (label)}
		<Tabs.Content class="flex flex-1 flex-col not-data-[state=active]:hidden" value={String(index)}>
			{#if tabs.length === 1}
				<!-- Only while it is open, because a map is a lot to draw. -->
				{#if !tabs[0].content || group === String(index)}
					{@render panel(tabs[0])}
				{/if}
			{:else}
				<Tabs.Root
					class="flex flex-1 flex-col"
					bind:value={() => opened[index] ?? '0', (tab) => (opened[index] = tab)}
				>
					<Tabs.List class="mb-3 flex flex-wrap gap-1">
						{#each tabs as { label }, tab (label)}
							<Tabs.Trigger
								class="tap rounded-md px-2 py-0.5 text-sm font-medium text-faded hover:text-ink data-[state=active]:bg-white/10 data-[state=active]:text-ink"
								value={String(tab)}
							>
								{label}
							</Tabs.Trigger>
						{/each}
					</Tabs.List>
					{#each tabs as tab, position (tab.label)}
						<Tabs.Content
							class="flex flex-1 flex-col not-data-[state=active]:hidden"
							value={String(position)}
						>
							{@render panel(tab)}
						</Tabs.Content>
					{/each}
				</Tabs.Root>
			{/if}
		</Tabs.Content>
	{/each}
</Tabs.Root>
