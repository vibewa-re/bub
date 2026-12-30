<script lang="ts">
	import AppWindow from '@lucide/svelte/icons/app-window';
	import Car from '@lucide/svelte/icons/car';
	import CircleQuestionMark from '@lucide/svelte/icons/circle-question-mark';
	import Gamepad2 from '@lucide/svelte/icons/gamepad-2';
	import Glasses from '@lucide/svelte/icons/glasses';
	import Laptop from '@lucide/svelte/icons/laptop';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import Monitor from '@lucide/svelte/icons/monitor';
	import MousePointerClick from '@lucide/svelte/icons/mouse-pointer-click';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import Tablet from '@lucide/svelte/icons/tablet';
	import Tv from '@lucide/svelte/icons/tv';
	import Watch from '@lucide/svelte/icons/watch';
	import type { AnalyticsRow, IconKey } from '#lib/analytics.ts';
	import { flagUrl } from '#lib/flags.ts';
	import SiteIcon from '#lib/components/SiteIcon.svelte';
	import { browserLogos, systemLogos } from '#lib/logos.ts';

	let { of: key, row }: { of: IconKey; row: AnalyticsRow } = $props();

	const deviceIcons: Record<string, typeof Tv> = {
		Mobile: Smartphone,
		Tablet,
		Desktop: Monitor,
		TV: Tv,
		Watch,
		Console: Gamepad2,
		VR: Glasses,
		Car
	};

	let logo = $derived(
		key === 'browser' ? browserLogos[row.value] : key === 'os' ? systemLogos[row.value] : undefined
	);
	/** Regions and cities start with the code of their country. */
	let flag = $derived(
		key === 'country' || key === 'region' || key === 'city'
			? flagUrl(row.value.slice(0, 2))
			: undefined
	);
	let Icon = $derived.by(() => {
		if (key === 'source') return MousePointerClick;
		if (!row.value) return CircleQuestionMark;
		if (key === 'browser') return AppWindow;
		if (key === 'os') return Laptop;
		if (key !== 'device') return MapPin;
		return deviceIcons[row.value] ?? CircleQuestionMark;
	});
</script>

<!-- Only decoration, because the text next to it says the same. -->
<span class="relative grid size-4 flex-none place-items-center text-faded" aria-hidden="true">
	{#if key === 'source' && row.value}
		<SiteIcon url={`https://${row.value}`} phones small />
	{:else if flag}
		<img class="h-auto w-4 rounded-xs" src={flag} alt="" width="16" height="11" loading="lazy" />
	{:else if logo}
		<svg class="size-4 fill-current" viewBox="0 0 24 24"><path d={logo} /></svg>
	{:else}
		<Icon class="size-4" />
	{/if}
</span>
