<script lang="ts">
	import CopyButton from '#lib/components/CopyButton.svelte';

	let { value, label, muted = false }: { value: string; label: string; muted?: boolean } = $props();
</script>

<!-- One box: the value, then a line and the button to copy it. Inside a `.field`, inputs would
	otherwise get a box of their own. -->
<div class={['joined w-full grid-cols-[minmax(0,1fr)_auto]', muted && 'border-line bg-muted']}>
	<input
		class={['part rounded-none border-0 bg-transparent', muted && 'text-faded']}
		{value}
		aria-label={label}
		readonly
		onfocus={(event) => event.currentTarget.select()}
	/>
	<CopyButton
		icon
		class={[
			'part grid w-11 place-items-center border-l px-0 text-faded hover:text-ink',
			muted ? 'border-line' : 'border-field-line'
		].join(' ')}
		{value}
		{label}
	/>
</div>
