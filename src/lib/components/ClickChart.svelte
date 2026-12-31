<script lang="ts">
	import { AreaChart, LinearGradient, Tooltip, Area } from 'layerchart/svg';
	import { count } from '#lib/analytics.ts';

	let {
		unit,
		points,
		days
	}: {
		unit: 'hour' | 'day' | 'week' | 'month';
		points: { start: number; clicks: number }[];
		/** The first and the last day that are counted, such as `2026-01-31`. */
		days: { from: string; to: string };
	} = $props();

	/** Room for a date below the chart, in pixels. */
	const TICK_WIDTH = 90;
	const MARGIN = 8;

	const formats = {
		hour: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
		day: { month: 'short', day: 'numeric' },
		week: { month: 'short', day: 'numeric' },
		month: { month: 'short', year: 'numeric' }
	} satisfies Record<string, Intl.DateTimeFormatOptions>;
	const longFormats = {
		hour: { month: 'short', day: 'numeric', ...formats.hour },
		day: { weekday: 'short', ...formats.day, year: 'numeric' },
		week: { ...formats.week, year: 'numeric' },
		month: { month: 'long', year: 'numeric' }
	} satisfies Record<string, Intl.DateTimeFormatOptions>;

	let short = $derived(new Intl.DateTimeFormat('en', { timeZone: 'UTC', ...formats[unit] }));
	let long = $derived(new Intl.DateTimeFormat('en', { timeZone: 'UTC', ...longFormats[unit] }));
	/** What a point covers. Of a week, only the days that are counted, which explains a low one. */
	const nameOf = (start: number) =>
		unit === 'week'
			? long.formatRange(
					Math.max(start, Date.parse(days.from)),
					Math.min(start + 6 * 86_400_000, Date.parse(days.to))
				)
			: long.format(start);

	let data = $derived(points.map(({ start, clicks }) => ({ date: new Date(start), clicks })));
	let highest = $derived(Math.max(...points.map(({ clicks }) => clicks)));

	let width = $state(0);
	/** Counted from the end, so that the latest date always has a label. */
	let dates = $derived.by(() => {
		const step = Math.max(1, Math.ceil((data.length * TICK_WIDTH) / Math.max(width, TICK_WIDTH)));
		return data.filter((_, index) => (data.length - 1 - index) % step === 0).map((d) => d.date);
	});
	/** Whole clicks only, up to a round number above the highest. */
	let levels = $derived.by(() => {
		const rough = Math.max(highest, 1) / 4;
		const power = 10 ** Math.floor(Math.log10(rough));
		const step = Math.max(1, [1, 2, 5, 10].find((size) => size * power >= rough)! * power);
		const steps = Math.ceil(Math.max(highest, 1) / step);
		return Array.from({ length: steps + 1 }, (_, index) => index * step);
	});
	let compact = new Intl.NumberFormat('en', { notation: 'compact' });
	let left = $derived(
		MARGIN + 9 * Math.max(...levels.map((level) => compact.format(level).length))
	);
</script>

<figure class="chart h-64 text-sm tabular-nums sm:h-80" bind:clientWidth={width}>
	<div
		class="size-full"
		role="img"
		aria-label="Clicks per {unit} from {short.format(points[0].start)} to {short.format(
			points[points.length - 1].start
		)}, up to {highest}"
	>
		<AreaChart
			{data}
			x="date"
			y="clicks"
			yDomain={[0, levels[levels.length - 1]]}
			yNice={false}
			padding={{ top: 8, right: 12, bottom: 30, left }}
			series={[{ key: 'clicks', color: 'var(--color-blue-soft)' }]}
			rule={false}
			props={{
				yAxis: { ticks: levels, format: (level: number) => compact.format(level) },
				grid: { yTicks: levels },
				xAxis: {
					ticks: dates,
					format: (date: Date) => short.format(date),
					tickLength: 8
				},
				highlight: { points: { r: 4 } }
			}}
		>
			{#snippet marks()}
				<LinearGradient
					stops={['color-mix(in srgb, var(--color-blue-bright) 55%, transparent)', 'transparent']}
					vertical
				>
					{#snippet children({ gradient })}
						<Area
							seriesKey="clicks"
							fill={gradient}
							line={{ stroke: 'var(--color-blue-soft)', strokeWidth: 2 }}
						/>
					{/snippet}
				</LinearGradient>
			{/snippet}
			{#snippet tooltip()}
				<Tooltip.Root variant="none" motion="none" portal={false}>
					{#snippet children({ data }: { data: { date: Date; clicks: number } })}
						<div class="tip">
							<p class="text-sm text-faded">{nameOf(data.date.getTime())}</p>
							<p class="font-semibold tabular-nums">
								{count.format(data.clicks)}
								{data.clicks === 1 ? 'click' : 'clicks'}
							</p>
						</div>
					{/snippet}
				</Tooltip.Root>
			{/snippet}
		</AreaChart>
	</div>
	<!-- The same for those who can't see the chart. -->
	<table class="sr-only">
		<caption>Clicks per {unit}, in UTC</caption>
		<tbody>
			{#each points as { start, clicks } (start)}
				<tr>
					<th scope="row">{nameOf(start)}</th>
					<td>{clicks}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</figure>

<style>
	.chart {
		--color-primary: var(--color-blue-soft);
		--color-surface-100: var(--color-field);
		--color-surface-content: var(--color-faded);

		:global(.lc-axis-tick-label) {
			font-size: 0.8125rem;
		}
	}
</style>
