<script lang="ts">
	import { onMount } from 'svelte';

	let space: HTMLElement;
	let stage: HTMLElement;
	let domain: HTMLElement;
	let slug: HTMLElement;

	let short = $state(false);
	let domainTransform = $state('none');
	let slugTransform = $state('none');

	// The bound wrappers never move, so their boxes give the exact place of each kept
	// piece in the long address. Only the elements inside them are transformed.
	function measure() {
		const area = stage.getBoundingClientRect();
		const from = domain.getBoundingClientRect();
		const to = slug.getBoundingClientRect();
		const scale = Math.min(area.width / (from.width + to.width), space.clientHeight / from.height);
		const top = area.bottom - from.height * scale;
		const place = (box: DOMRect, left: number) =>
			`translate(${left - box.left}px, ${top - box.top}px) scale(${scale})`;

		domainTransform = place(from, area.left);
		// Overlap by a pixel so antialiasing leaves no seam in the underline.
		slugTransform = place(to, area.left + from.width * scale - 1);
	}

	onMount(() => {
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const observer = new ResizeObserver(measure);
		let timer: ReturnType<typeof setTimeout>;
		let gone = false;

		void document.fonts.ready.then(() => {
			if (gone) return;
			timer = setTimeout(
				() => {
					observer.observe(space);
					observer.observe(stage);
					measure();
					short = true;
				},
				still ? 0 : 1200
			);
		});

		return () => {
			gone = true;
			clearTimeout(timer);
			observer.disconnect();
		};
	});
</script>

<div class="space" bind:this={space}>
	<!-- prettier-ignore -->
	<div
	class={["stage", { short }]}
	bind:this={stage}
	role="img"
	aria-label="A long web address shortened to example.com/menu"
><span class="rest">https://www.</span><span
	class="slot" bind:this={domain}><span class="kept" style:transform={short ? domainTransform : "none"}>example.com</span></span><span
	class="rest">/2026/events/winter-market/vendors</span><span
	class="slot" bind:this={slug}><span class="kept" style:transform={short ? slugTransform : "none"}>/menu</span></span><span
	class="rest">-final-v3.pdf?utm_source=newsletter&amp;utm_medium=email&amp;utm_campaign=winter-market-2026&amp;ref=footer-link</span></div>
</div>

<style>
	/* Takes the room the page has left, instead of making the page taller than the screen. */
	.space {
		display: flex;
		align-items: flex-end;
		container-type: size;
	}

	/*
	 * The largest size at which the address fits the space. Each line below is the size for
	 * one number of lines, from 2 to 12: as high as that many lines allow, and as wide.
	 */
	.stage {
		position: relative;
		width: 100%;
		font-size: max(
			1rem,
			min(46cqh, 2.3cqw),
			min(30.7cqh, 3.4cqw),
			min(23cqh, 4.5cqw),
			min(18.4cqh, 5.5cqw),
			min(15.3cqh, 6.6cqw),
			min(13.1cqh, 7.6cqw),
			min(11.5cqh, 8.6cqw),
			min(10.2cqh, 9.6cqw),
			min(9.2cqh, 10.6cqw),
			min(8.4cqh, 11.6cqw),
			min(7.7cqh, 12.6cqw)
		);
		font-weight: 600;
		line-height: 1.08;
		letter-spacing: -0.02em;
		word-break: break-all;
	}

	.rest {
		color: var(--faded);
		transition: opacity 500ms ease-out;
	}

	.slot,
	.kept {
		display: inline-block;
		white-space: nowrap;
	}

	.kept {
		text-decoration: underline;
		text-decoration-thickness: 0.06em;
		text-underline-offset: 0.1em;
		transform-origin: 0 0;
		transition: transform 900ms 250ms cubic-bezier(0.7, 0, 0.15, 1);
	}

	.short .rest {
		opacity: 0;
	}

	@media (prefers-reduced-motion: reduce) {
		.rest,
		.kept {
			transition: none;
		}
	}
</style>
