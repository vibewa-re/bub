<script lang="ts">
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { parseDate, type DateValue } from '@internationalized/date';
	import { DateRangePicker, Popover, type DateRange } from 'bits-ui';
	import { MediaQuery } from 'svelte/reactivity';
	import Drawer from '#lib/components/Drawer.svelte';

	let {
		period,
		periods,
		days,
		choosable,
		onperiod,
		ondays
	}: {
		/** One of the periods, or `custom` for days that someone chose. */
		period: string;
		periods: { value: string; label: string }[];
		/** The first and the last day that are shown, such as `2026-01-31`. */
		days: { from: string; to: string };
		/** The first and the last day there is anything to see for. */
		choosable: { from: string; to: string };
		onperiod: (period: string) => void;
		ondays: (from: string, to: string) => void;
	} = $props();

	const phone = new MediaQuery('width < 40rem');
	/** Whether two months fit next to each other. */
	const wide = new MediaQuery('width >= 50rem');

	let open = $state(false);
	let custom = $derived(period === 'custom');

	const shown = (): DateRange => {
		const range = { start: parseDate(days.from), end: parseDate(days.to) };
		// The calendar opens where the range starts, which would be far from today for a long period.
		return custom || range.end.compare(range.start) < 31
			? range
			: { start: undefined, end: undefined };
	};
	/** What is marked in the calendar, which has no end while someone is choosing. */
	let marked = $derived(shown());
	let month = $state<DateValue>();

	const full = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
	const short = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
	const monthName = new Intl.DateTimeFormat('en', {
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC'
	});

	let label = $derived.by(() => {
		if (!custom) return periods.find(({ value }) => value === period)?.label ?? '';
		const thisYear = days.from.slice(0, 4) === choosable.to.slice(0, 4);
		return (thisYear ? short : full).formatRange(new Date(days.from), new Date(days.to));
	});

	/** Goes to the months to start with, and on closing forgets a range that was only half chosen. */
	function reset(opens: boolean) {
		if (!opens) {
			// Not on opening, because the calendar goes to the start of any new range.
			marked = shown();
			return;
		}
		// The second month is the current one at most, because there is nothing to choose after it.
		const latest = parseDate(choosable.to).subtract({ months: wide.current ? 1 : 0 });
		month = marked.start && marked.start.compare(latest) < 0 ? marked.start : latest;
	}

	function choose({ start, end }: DateRange) {
		if (!open || !start || !end) return;
		open = false;
		ondays(start.toString(), end.toString());
	}

	function choosePeriod(value: string) {
		open = false;
		onperiod(value);
	}
</script>

{#snippet button(props: Record<string, unknown>)}
	<button {...props} class="button quiet" type="button" aria-label="Period: {label}">
		<CalendarDays />
		<span class="truncate">{label}</span>
		<ChevronDown class="text-faded" />
	</button>
{/snippet}

{#snippet calendar()}
	<DateRangePicker.Calendar>
		{#snippet children({ months, weekdays })}
			<div class="flex gap-5">
				{#each months as { value, weeks }, index (value.toString())}
					<div class="min-w-0 flex-1 sm:w-64">
						<div class="mb-1 grid grid-cols-[2.25rem_1fr_2.25rem] items-center text-center">
							{#if index === 0}
								<DateRangePicker.PrevButton
									class="icon disabled:pointer-events-none disabled:opacity-40"
									aria-label="Previous month"
								>
									<ChevronLeft />
								</DateRangePicker.PrevButton>
							{/if}
							<span class="col-start-2 font-semibold">{monthName.format(value.toDate('UTC'))}</span>
							{#if index === months.length - 1}
								<DateRangePicker.NextButton
									class="icon disabled:pointer-events-none disabled:opacity-40"
									aria-label="Next month"
								>
									<ChevronRight />
								</DateRangePicker.NextButton>
							{/if}
						</div>
						<DateRangePicker.Grid class="w-full table-fixed">
							<DateRangePicker.GridHead>
								<DateRangePicker.GridRow>
									{#each weekdays as weekday, index (index)}
										<DateRangePicker.HeadCell class="pb-1 text-xs font-medium text-faded">
											{weekday.slice(0, 2)}
										</DateRangePicker.HeadCell>
									{/each}
								</DateRangePicker.GridRow>
							</DateRangePicker.GridHead>
							<DateRangePicker.GridBody>
								{#each weeks as week (week[0].toString())}
									<DateRangePicker.GridRow>
										{#each week as date (date.toString())}
											<DateRangePicker.Cell class="px-0 py-0.5" {date} month={value}>
												<DateRangePicker.Day class="day in-range" />
											</DateRangePicker.Cell>
										{/each}
									</DateRangePicker.GridRow>
								{/each}
							</DateRangePicker.GridBody>
						</DateRangePicker.Grid>
					</div>
				{/each}
			</div>
		{/snippet}
	</DateRangePicker.Calendar>
	<p class="pt-2 text-center text-sm text-faded">
		{marked.start && !marked.end ? 'Now choose the last day.' : 'Choose the first and last day.'}
		Days are in UTC.
	</p>
{/snippet}

<DateRangePicker.Root
	bind:open={() => open && !phone.current, (opens) => (open = opens)}
	onOpenChange={reset}
	bind:value={marked}
	bind:placeholder={month}
	onValueChange={choose}
	minValue={parseDate(choosable.from)}
	maxValue={parseDate(choosable.to)}
	numberOfMonths={wide.current ? 2 : 1}
	calendarLabel="Period"
	weekdayFormat="short"
	closeOnRangeSelect={false}
	fixedWeeks
	preventDeselect
>
	<!-- Without the attributes of a field to type in, because there is none. -->
	{#snippet child()}
		{#if phone.current}
			<Drawer title="Period" bind:open onOpenChange={reset} trigger={button}>
				<div class="mb-4 flex flex-wrap gap-2">
					{#each periods as { value, label } (value)}
						<button
							class={['chip', value === period && 'border-blue-bright bg-blue-bright/25']}
							type="button"
							aria-pressed={value === period}
							onclick={() => choosePeriod(value)}
						>
							{label}
						</button>
					{/each}
				</div>
				{@render calendar()}
			</Drawer>
		{:else}
			<DateRangePicker.Trigger>
				{#snippet child({ props })}{@render button(props)}{/snippet}
			</DateRangePicker.Trigger>
			<Popover.Portal>
				<DateRangePicker.Content
					class="menu flex max-h-(--bits-popover-content-available-height) overflow-y-auto"
					align="end"
					sideOffset={8}
					collisionPadding={8}
				>
					<div class="w-44 flex-none border-r border-line pr-1">
						{#each periods as { value, label } (value)}
							<button
								class="menu-link hover:bg-muted focus-visible:bg-muted"
								type="button"
								aria-pressed={value === period}
								onclick={() => choosePeriod(value)}
							>
								{label}
								{#if value === period}<Check class="ml-auto" />{/if}
							</button>
						{/each}
					</div>
					<div class="p-3">{@render calendar()}</div>
				</DateRangePicker.Content>
			</Popover.Portal>
		{/if}
	{/snippet}
</DateRangePicker.Root>
