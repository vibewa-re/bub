<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import type { DateValue } from '@internationalized/date';
	import { Calendar } from 'bits-ui';

	let { label, value = $bindable() }: { label: string; value: DateValue | undefined } = $props();
</script>

<Calendar.Root type="single" calendarLabel={label} weekdayFormat="short" fixedWeeks bind:value>
	{#snippet children({ months, weekdays })}
		<Calendar.Header class="mb-2 flex items-center justify-between">
			<Calendar.PrevButton class="icon"><ChevronLeft /></Calendar.PrevButton>
			<Calendar.Heading class="font-semibold" />
			<Calendar.NextButton class="icon"><ChevronRight /></Calendar.NextButton>
		</Calendar.Header>
		{#each months as month (month.value.toString())}
			<Calendar.Grid class="w-full table-fixed">
				<Calendar.GridHead>
					<Calendar.GridRow>
						{#each weekdays as weekday, index (index)}
							<Calendar.HeadCell class="pb-1 text-xs font-medium text-faded">
								{weekday.slice(0, 2)}
							</Calendar.HeadCell>
						{/each}
					</Calendar.GridRow>
				</Calendar.GridHead>
				<Calendar.GridBody>
					{#each month.weeks as week (week[0].toString())}
						<Calendar.GridRow>
							{#each week as date (date.toString())}
								<Calendar.Cell class="p-0.5" {date} month={month.value}>
									<Calendar.Day class="day" />
								</Calendar.Cell>
							{/each}
						</Calendar.GridRow>
					{/each}
				</Calendar.GridBody>
			</Calendar.Grid>
		{/each}
	{/snippet}
</Calendar.Root>
