<script lang="ts">
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Tooltip from '#lib/components/Tooltip.svelte';
	import { parseColor } from '#lib/qr-code.ts';

	let {
		label,
		value = $bindable(),
		warning = ''
	}: {
		label: string;
		value: string;
		/** What is wrong with the color, behind an icon so that nothing moves when it shows up. */
		warning?: string;
	} = $props();

	// What is being typed, until it is a color.
	let typed = $state<string | null>(null);
</script>

<!-- A color to pick, or to paste as a hex code. -->
<div class="grid gap-1" role="group" aria-label={label}>
	<span class="font-medium" aria-hidden="true">{label}</span>
	<div
		class="flex min-h-10 items-center gap-2 rounded-lg border border-field-line bg-field px-2 focus-within-ring pointer-coarse:min-h-11"
	>
		<input
			class="swatch size-6 flex-none cursor-pointer rounded-md border border-field-line outline-none"
			type="color"
			aria-label="Pick {label.toLowerCase()}"
			bind:value={
				() => value,
				(picked) => {
					value = picked;
					typed = null;
				}
			}
		/>
		<input
			class="w-full min-w-0 py-2 tabular-nums outline-none"
			aria-label="{label} as a hex code"
			maxlength="20"
			autocapitalize="none"
			autocomplete="off"
			spellcheck="false"
			value={typed ?? value}
			oninput={(event) => {
				typed = event.currentTarget.value;
				// Three digits may be on the way to six, and only count once the field is left.
				if (typed.replace('#', '').trim().length === 6) value = parseColor(typed) ?? value;
			}}
			onchange={() => {
				value = parseColor(typed) ?? value;
				typed = null;
			}}
		/>
		{#if warning}
			<Tooltip text={warning} tap>
				{#snippet trigger(props)}
					<button
						{...props}
						class="tap flex-none cursor-help rounded-md text-yellow"
						type="button"
						aria-label={warning}
					>
						<TriangleAlert class="size-5" />
					</button>
				{/snippet}
			</Tooltip>
		{/if}
	</div>
	<span class="sr-only" role="status">{warning}</span>
</div>

<style>
	.swatch {
		appearance: none;
		overflow: hidden;
		padding: 0;
	}

	.swatch::-webkit-color-swatch-wrapper {
		padding: 0;
	}

	.swatch::-webkit-color-swatch {
		border: 0;
	}

	.swatch::-moz-color-swatch {
		border: 0;
	}
</style>
