<script lang="ts">
	import { onMount } from 'svelte';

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
		const scale = area.width / (from.width + to.width);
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

<style>
	.stage {
		position: relative;
		font-size: clamp(2.5rem, min(6.6vw, 10.5svh), 9rem);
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
