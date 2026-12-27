<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import { Avatar } from 'bits-ui';

	let { name, src, class: size }: { name: string; src?: string; class?: ClassValue } = $props();
</script>

<!-- Someone's picture, or the first letter of their name. The name itself has to be close by. -->
<Avatar.Root>
	{#snippet child({ props })}
		<span
			{...props}
			class={[
				'grid flex-none place-items-center overflow-hidden rounded-full bg-white leading-none font-bold text-blue',
				size
			]}
			aria-hidden="true"
		>
			<Avatar.Image class="size-full object-cover" {src} alt="" referrerpolicy="no-referrer" />
			<Avatar.Fallback>{[...name][0]?.toUpperCase()}</Avatar.Fallback>
		</span>
	{/snippet}
</Avatar.Root>
