<script lang="ts">
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import CalendarX from '@lucide/svelte/icons/calendar-x';
	import CornerDownRight from '@lucide/svelte/icons/corner-down-right';
	import Gauge from '@lucide/svelte/icons/gauge';
	import Lock from '@lucide/svelte/icons/lock';
	import Search from '@lucide/svelte/icons/search';
	import Tooltip from '#lib/components/Tooltip.svelte';
	import { isOver, type LinkOptions, type LinkState } from '#lib/link-options.ts';
	import { shortenUrl } from '#lib/web-url.ts';

	let {
		link,
		labels = false
	}: {
		link: LinkOptions & { state: LinkState };
		/** Writes out what the icons mean, where there is room for it. */
		labels?: boolean;
	} = $props();

	const moment = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });
	const names = { scheduled: 'Scheduled', expired: 'Expired', 'used up': 'Used up' };

	let options = $derived.by(() => {
		const { state, maxUses, uses, startsAt, expiresAt } = link;
		const then = link.expiredUrl ? `, then leads to ${shortenUrl(link.expiredUrl)}` : '';
		const start = startsAt && moment.format(startsAt);
		const end = expiresAt && moment.format(expiresAt);
		return [
			link.hasPassword && {
				icon: Lock,
				label: 'Password',
				text: 'Asks visitors for a password'
			},
			maxUses !== null && {
				icon: Gauge,
				label: `${uses} of ${maxUses} uses`,
				text: `Stops working after ${maxUses} ${maxUses === 1 ? 'use' : 'uses'}${then}. Used ${uses} of ${maxUses} so far.`
			},
			start &&
				state === 'scheduled' && {
					icon: CalendarClock,
					label: `Starts ${start}`,
					text: `Starts working on ${start}`
				},
			end && {
				icon: CalendarX,
				label: `${state === 'expired' ? 'Expired' : 'Expires'} ${end}`,
				text: `${state === 'expired' ? 'Stopped' : 'Stops'} working on ${end}${then}`
			},
			labels &&
				link.expiredUrl && {
					icon: CornerDownRight,
					label: `Then ${shortenUrl(link.expiredUrl)}`,
					text: ''
				},
			labels && link.indexable && { icon: Search, label: 'In search engines', text: '' }
		].filter((option) => typeof option === 'object' && option !== null);
	});
</script>

<!-- Whether a link works comes first, in words. The icons say why. -->
{#if link.state !== 'active'}
	<span
		class={[
			'flex-none rounded-md px-1.5 py-0.5 text-xs font-semibold',
			isOver(link.state) ? 'bg-red/15 text-red' : 'bg-blue-soft/15 text-blue-soft'
		]}
	>
		{names[link.state]}
	</span>
{/if}
{#each options as { icon: Icon, label, text } (label)}
	{#if labels}
		<span class="badge max-w-full"><Icon /><span class="truncate">{label}</span></span>
	{:else}
		<Tooltip {text} tap>
			{#snippet trigger(props)}
				<button
					{...props}
					class="-m-1 flex-none cursor-default p-1 text-faded hover:text-ink"
					type="button"
					aria-label={text}
				>
					<Icon class="size-4" />
				</button>
			{/snippet}
		</Tooltip>
	{/if}
{/each}
