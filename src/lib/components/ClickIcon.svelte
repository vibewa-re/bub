<script lang="ts">
	import AppWindow from '@lucide/svelte/icons/app-window';
	import CircleQuestionMark from '@lucide/svelte/icons/circle-question-mark';
	import Laptop from '@lucide/svelte/icons/laptop';
	import Monitor from '@lucide/svelte/icons/monitor';
	import MousePointerClick from '@lucide/svelte/icons/mouse-pointer-click';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import Tablet from '@lucide/svelte/icons/tablet';
	import Tv from '@lucide/svelte/icons/tv';
	import type { AnalyticsRow } from '#lib/analytics.ts';
	import SiteIcon from '#lib/components/SiteIcon.svelte';
	import { browserLogos, systemLogos } from '#lib/logos.ts';

	/** Only where a click came from and what it was made with have icons. */
	let { of: key, row }: { of: 'source' | 'browser' | 'os' | 'device'; row: AnalyticsRow } =
		$props();

	const sizes: Record<string, typeof Tv> = {
		Mobile: Smartphone,
		Tablet,
		Desktop: Monitor,
		TV: Tv
	};

	let logo = $derived(
		key === 'browser' ? browserLogos[row.value] : key === 'os' ? systemLogos[row.value] : undefined
	);
	let Icon = $derived.by(() => {
		if (key === 'source') return MousePointerClick;
		if (!row.value) return CircleQuestionMark;
		if (key === 'browser') return AppWindow;
		if (key === 'os') return Laptop;
		return sizes[row.value] ?? CircleQuestionMark;
	});
</script>

<!-- Only decoration, because the text next to it says the same. -->
<span class="relative grid size-4 flex-none place-items-center text-faded" aria-hidden="true">
	{#if key === 'source' && row.value}
		<SiteIcon url={`https://${row.value}`} phones small />
	{:else if logo}
		<svg class="size-4 fill-current" viewBox="0 0 24 24"><path d={logo} /></svg>
	{:else}
		<Icon class="size-4" />
	{/if}
</span>
