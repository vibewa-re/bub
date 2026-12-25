<script lang="ts">
	let { unit, bars }: { unit: 'day' | 'month'; bars: { start: number; clicks: number }[] } =
		$props();

	let format = $derived(
		new Intl.DateTimeFormat('en', {
			timeZone: 'UTC',
			month: 'short',
			...(unit === 'day' ? { day: 'numeric' } : { year: 'numeric' })
		})
	);
	let highest = $derived(Math.max(...bars.map((bar) => bar.clicks)));
	let first = $derived(format.format(bars[0].start));
	let last = $derived(format.format(bars[bars.length - 1].start));

	let pointed = $state<number | null>(null);
	let selected = $derived(bars.find((bar) => bar.start === pointed));

	const clicks = (count: number) => `${count} ${count === 1 ? 'click' : 'clicks'}`;
</script>

<figure>
	<figcaption>
		{#if selected}
			{format.format(selected.start)}: {clicks(selected.clicks)}
		{:else}
			Clicks per {unit}, up to {highest}
		{/if}
	</figcaption>
	<div
		class="bars"
		role="img"
		aria-label="Clicks per {unit} from {first} to {last}, up to {highest}"
		onpointerleave={() => (pointed = null)}
	>
		{#each bars as bar (bar.start)}
			<div class="column" role="presentation" onpointerenter={() => (pointed = bar.start)}>
				<div class="bar" style:height="{highest && (bar.clicks / highest) * 100}%"></div>
			</div>
		{/each}
	</div>
	<div class="range"><span>{first}</span><span>{last} (UTC)</span></div>
</figure>

<style>
	figcaption,
	.range {
		color: var(--faded);
		font-variant-numeric: tabular-nums;
	}

	.bars {
		display: flex;
		height: 9rem;
		margin: 0.5rem 0 0.35rem;
		border-bottom: 1px solid var(--field-border);
	}

	.column {
		display: flex;
		flex: 1;
		align-items: end;
		min-width: 0;
		padding: 0 1px;
	}

	.column:hover {
		background: var(--line);
	}

	.bar {
		width: 100%;
		background: var(--accent);
	}

	.range {
		display: flex;
		justify-content: space-between;
		font-size: 0.875rem;
	}
</style>
