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
	<figcaption class="text-faded tabular-nums">
		{#if selected}
			{format.format(selected.start)}: {clicks(selected.clicks)}
		{:else}
			Clicks per {unit}, up to {highest}
		{/if}
	</figcaption>
	<div
		class="my-2 flex h-36 border-b border-field-line"
		role="img"
		aria-label="Clicks per {unit} from {first} to {last}, up to {highest}"
		onpointerleave={() => (pointed = null)}
	>
		{#each bars as bar (bar.start)}
			<div
				class="flex min-w-0 flex-1 items-end px-px hover:bg-line"
				role="presentation"
				onpointerenter={() => (pointed = bar.start)}
			>
				<div
					class="w-full bg-blue-soft"
					style:height="{highest && (bar.clicks / highest) * 100}%"
				></div>
			</div>
		{/each}
	</div>
	<div class="flex justify-between text-sm text-faded tabular-nums">
		<span>{first}</span><span>{last} (UTC)</span>
	</div>
</figure>
