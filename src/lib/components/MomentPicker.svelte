<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import Calendar from '#lib/components/Calendar.svelte';
	import type { Typed } from '#lib/moments.ts';

	let { label, typed = $bindable() }: { label: string; typed: Typed } = $props();

	const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_', ' ');
	const long = new Intl.DateTimeFormat('en', { dateStyle: 'full', timeZone: 'UTC' });
</script>

<div class="grid gap-2">
	<div class="flex min-h-9 items-center justify-between gap-2">
		<span class={typed.day ? 'font-medium' : 'text-faded'}>
			{typed.day ? long.format(typed.day.toDate('UTC')) : 'Choose a day'}
		</span>
		{#if typed.day}
			<button
				class="icon text-faded hover:text-ink"
				type="button"
				aria-label="Clear the day"
				onclick={() => (typed.day = undefined)}
			>
				<X class="size-5" />
			</button>
		{/if}
	</div>
	<Calendar {label} bind:value={typed.day} />
	<label class="field grid-cols-[1fr_auto] items-center gap-x-4">
		<span class="grid">
			Time
			<small class="text-faded">In your time zone, {timeZone}</small>
		</span>
		<input type="time" bind:value={typed.time} required />
	</label>
</div>
