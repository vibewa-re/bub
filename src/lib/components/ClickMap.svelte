<script lang="ts">
	import { geoNaturalEarth1 } from 'd3-geo';
	import { Chart, Circle, GeoPath, GeoPoint, Layer, Tooltip } from 'layerchart/svg';
	import type { Snippet } from 'svelte';
	import { count, type AnalyticsRow } from '#lib/analytics.ts';
	import ClickIcon from '#lib/components/ClickIcon.svelte';
	import { points, shapes, world } from '#lib/world.ts';

	let {
		rows,
		href
	}: {
		/** The clicks per country. */
		rows: AnalyticsRow[];
		/** Leads to only the clicks from a country, or to all again if they are what is shown already. */
		href: (country: string) => string;
	} = $props();

	/** How far around a point it can be hit, in pixels. */
	const REACH = 10;

	const onMap = new Set([...shapes, ...points].map(({ code }) => code).filter(Boolean));

	let known = $derived(rows.filter(({ value }) => value));
	let clicked = $derived(new Map(known.map((row) => [row.value, row])));
	let most = $derived(Math.max(0, ...known.map(({ clicks }) => clicks)));
	let least = $derived(Math.min(most, ...known.map(({ clicks }) => clicks)));
	/** Clicks without a location, or from the few places that the map leaves out. */
	let missing = $derived(
		rows.filter(({ value }) => !onMap.has(value)).reduce((sum, { clicks }) => sum + clicks, 0)
	);

	const LEAST = 'var(--least)';
	const MOST = 'var(--most)';
	/** By magnitude, or a single busy country would leave all others looking the same. */
	const colorOf = (clicks: number) => {
		const part = most > least ? Math.log(clicks / least) / Math.log(most / least) : 1;
		return `color-mix(in oklab, ${MOST} ${Math.round(part * 100)}%, ${LEAST})`;
	};

	type Project = (place: [number, number]) => [number, number] | null;
	/** The points with clicks, because the others would look like dust. */
	function shownPoints(project: Project | undefined) {
		const shown = points.flatMap(({ code, long, lat }) => {
			const row = clicked.get(code);
			const [x, y] = project?.([long, lat]) ?? [0, 0];
			return row ? [{ row, long, lat, x, y }] : [];
		});
		return shown.map((point) => {
			const distances = shown
				.filter((other) => other !== point)
				.map(({ x, y }) => Math.hypot(x - point.x, y - point.y));
			// Up to halfway to the next one, so that each can be hit.
			return { ...point, reach: Math.min(REACH, ...distances.map((distance) => distance / 2)) };
		});
	}

	const clicksOf = ({ clicks }: AnalyticsRow) =>
		`${count.format(clicks)} ${clicks === 1 ? 'click' : 'clicks'}`;
</script>

<div class="map my-auto">
	<div class="aspect-[2.2]" role="group" aria-label="Map of the clicks per country">
		<Chart data={rows} geo={{ projection: geoNaturalEarth1, fitGeojson: world }}>
			{#snippet children({ context })}
				{const shown = $derived(shownPoints(context.geo.projection))}
				{#snippet country(row: AnalyticsRow, children: Snippet, repeated = false)}
					<!-- With its namespace, because Svelte can't tell that this is inside an SVG. -->
					<svelte:element
						this={'a'}
						xmlns="http://www.w3.org/2000/svg"
						class={['country', repeated && 'repeated']}
						href={href(row.value)}
						aria-label="{row.label}: {clicksOf(row)}"
						aria-hidden={repeated || undefined}
						tabindex={repeated ? -1 : undefined}
						data-sveltekit-reset="false"
						style:fill={colorOf(row.clicks)}
						role="link"
						onpointermove={(event: PointerEvent) => {
							// A tap already leads on to the country.
							if (event.pointerType !== 'touch') context.tooltip.show(event, row);
						}}
						onpointerleave={() => context.tooltip.hide()}
					>
						{@render children()}
					</svelte:element>
				{/snippet}

				<Layer>
					<!-- Around the points, to hit them more easily. Below everything else, or they would cover
					     the countries next to them: all of Germany is this close to Luxembourg. -->
					{#each shown as { row, long, lat, reach } (row.value)}
						{#snippet around()}
							<GeoPoint {long} {lat} r={reach} fill="transparent" stroke="none" />
						{/snippet}
						{@render country(row, around, true)}
					{/each}
					{#each shapes as { shape, code }, index (index)}
						{const row = $derived(clicked.get(code))}
						{#if row}
							{#snippet outline()}<GeoPath geojson={shape} />{/snippet}
							{@render country(row, outline)}
						{:else}
							<GeoPath geojson={shape} class="empty" />
						{/if}
					{/each}
					{#each shown as { row, long, lat, reach } (row.value)}
						{#snippet dot()}
							<!-- Only its middle can be hit, because the rest covers what is around it. -->
							<GeoPoint {long} {lat}>
								<Circle r={2.5} class="dot" />
								<Circle r={Math.min(1, reach)} stroke="none" />
							</GeoPoint>
						{/snippet}
						{@render country(row, dot)}
					{/each}
				</Layer>

				<Tooltip.Root variant="none" motion="none" portal={false}>
					{#snippet children({ data: row }: { data: AnalyticsRow })}
						<div class="rounded-lg border border-line bg-muted px-3 py-2 shadow-2xl">
							<p class="flex items-center gap-2 text-sm text-faded">
								<ClickIcon of="country" {row} />{row.label}
							</p>
							<p class="font-semibold tabular-nums">{clicksOf(row)}</p>
						</div>
					{/snippet}
				</Tooltip.Root>
			{/snippet}
		</Chart>
	</div>
	<div
		class="mt-3 flex items-center justify-center gap-2 text-sm text-faded tabular-nums"
		aria-hidden="true"
	>
		{#if most > least}
			{count.format(least)}
			<span class="legend h-2 w-28 rounded-full"></span>
			{count.format(most)} clicks
		{:else if most > 0}
			<span class="size-2.5 rounded-full" style:background={MOST}></span>
			{count.format(most)}
			{most === 1 ? 'click' : 'clicks'}
		{:else}
			No clicks from a known country
		{/if}
	</div>
	{#if missing > 0}
		<p class="mt-1 text-center text-sm text-faded">
			{count.format(missing)}
			{missing === 1 ? 'click' : 'clicks'} from elsewhere or unknown places
			{missing === 1 ? "isn't" : "aren't"} on the map
		</p>
	{/if}
</div>

<style>
	.map {
		--least: var(--color-blue-bright);
		--most: #d6d6ff;

		/* LayerChart draws these, so Svelte doesn't know them. */
		:global(.lc-geo-path),
		:global(.dot) {
			stroke: var(--color-field);
			stroke-width: 0.4;
			stroke-linejoin: round;
		}

		:global(.empty) {
			fill: var(--color-line);
		}

		:global(.empty),
		:global(.dot) {
			pointer-events: none;
		}

		:global(.country :is(.lc-geo-path, .dot)) {
			fill: inherit;
		}

		/* Borders lie half on the neighbour. */
		:global(.country .lc-geo-path) {
			pointer-events: fill;
		}

		:global(.country) {
			outline: none;
		}

		:global(.country:is(:hover, :focus-visible) :is(.lc-geo-path, .dot)) {
			stroke: var(--color-ink);
			stroke-width: 1;
		}
	}

	.legend {
		background: linear-gradient(in oklab to right, var(--least), var(--most));
	}
</style>
