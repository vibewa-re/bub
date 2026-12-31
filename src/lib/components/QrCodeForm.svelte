<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import { onMount } from 'svelte';
	import Checkbox from '#lib/components/Checkbox.svelte';
	import ColorField from '#lib/components/ColorField.svelte';
	import ShapeField from '#lib/components/ShapeField.svelte';
	import { download } from '#lib/download.ts';
	import { drawPicture } from '#lib/draw-picture.ts';
	import {
		cornerPath,
		defaultStyle,
		dotsPath,
		isScannable,
		qrCodeSvg,
		readStyle,
		type Shape
	} from '#lib/qr-code.ts';
	import { toast } from '#lib/toasts.svelte.ts';

	let {
		url,
		name,
		icon
	}: {
		/** Where the code leads to. */
		url: string;
		/** The short link, as people read it. */
		name: string;
		/** The address of the organization's icon, if it has one. */
		icon?: string;
	} = $props();

	/** The style is kept in the browser, so that the codes of several links look alike. */
	const STORED = 'bub-qr-code';
	/** Sharp enough for print. */
	const PNG_WIDTH = 2048;

	function stored(): string | null {
		try {
			return localStorage.getItem(STORED);
		} catch {
			return null;
		}
	}

	// Only opens in the browser.
	let style = $state(readStyle(stored()));
	/** The icon as a PNG inside an address, so that files don't depend on bub. '' until it is there. */
	let logo = $state('');
	let unreadable = $state(false);
	let busy = $state(false);

	let withLogo = $derived(style.logo && icon !== undefined && !unreadable);
	let drawn = $derived(qrCodeSvg(url, { ...style, logo: withLogo }, logo));
	let custom = $derived(JSON.stringify(style) !== JSON.stringify(defaultStyle));

	$effect(() => {
		try {
			localStorage.setItem(STORED, JSON.stringify(style));
		} catch {
			// The browser keeps nothing, so the next code starts over.
		}
	});

	onMount(async () => {
		if (!icon) return;
		try {
			logo = (await drawPicture(icon, 512)).toDataURL('image/png');
		} catch {
			unreadable = true;
		}
	});

	const addressOf = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;
	let fileName = $derived(`qr-${name.replace(/[^\p{L}\p{N}.]+/gu, '-').replace(/-$/, '')}`);

	async function savePng() {
		busy = true;
		try {
			const { svg, pixels } = qrCodeSvg(url, { ...style, logo: withLogo }, logo, PNG_WIDTH);
			const canvas = await drawPicture(addressOf(svg), pixels);
			const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
			if (!png) throw new Error("The picture couldn't be written.");
			download(png, `${fileName}.png`);
		} catch {
			toast("Your browser couldn't make the PNG. Try the SVG.", { tone: 'error' });
		}
		busy = false;
	}

	/** A few modules that show how neighbours connect. */
	const example = ['110', '011', '101'];
	const drawDots = (shape: Shape) => dotsPath(3, (x, y) => example[y]?.[x] === '1', shape);
</script>

<div class="form">
	<div class="grid justify-items-center gap-2">
		<img
			class="size-52 rounded-lg sm:size-60"
			src={addressOf(drawn.svg)}
			alt="QR code that leads to {name}"
		/>
		<p class="text-center text-sm wrap-anywhere text-faded">{name}</p>
	</div>
	<div class="grid grid-cols-2 gap-x-3 gap-y-4">
		<ColorField
			label="Color"
			bind:value={style.color}
			warning={isScannable(style)
				? ''
				: 'Some phones may not read this. Choose a darker color or a lighter background.'}
		/>
		<ColorField label="Background" bind:value={style.background} />
		<ShapeField label="Dots" size={3} draw={drawDots} bind:value={style.dots} />
		<ShapeField
			label="Corners"
			size={7}
			draw={(shape: Shape) => cornerPath(0, 0, shape)}
			bind:value={style.corners}
		/>
	</div>
	{#if icon && !unreadable}
		<Checkbox name="logo" bind:checked={style.logo}>
			Show the organization's icon in the middle
			{#if withLogo && !drawn.hasLogo}
				<small class="hint block">This link is too long for a code with an icon</small>
			{/if}
		</Checkbox>
	{:else}
		<p class="hint">
			{unreadable
				? "Your browser can't open the organization's icon, so the code can't show it."
				: 'Once the organization has an icon, the code can show it in the middle.'}
		</p>
	{/if}
	<div class="actions">
		<button
			class="button"
			type="button"
			disabled={busy || (withLogo && !logo)}
			onclick={() => void savePng()}
		>
			<Download />PNG
		</button>
		<button
			class="button quiet"
			type="button"
			disabled={withLogo && !logo}
			onclick={() => download(new Blob([drawn.svg], { type: 'image/svg+xml' }), `${fileName}.svg`)}
		>
			<Download />SVG
		</button>
		{#if custom}
			<button class="text-button" type="button" onclick={() => (style = { ...defaultStyle })}>
				Reset
			</button>
		{/if}
	</div>
</div>
