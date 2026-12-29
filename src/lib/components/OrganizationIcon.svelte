<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import { Avatar } from 'bits-ui';

	let { name, src, class: size }: { name: string; src?: string; class?: ClassValue } = $props();
</script>

<!-- An organization's icon, or the first letter of its name. The name itself has to be close by. -->
<Avatar.Root>
	{#snippet child({ props })}
		<span
			{...props}
			class={[
				'grid flex-none place-items-center overflow-hidden rounded-md bg-yellow leading-none font-bold text-navy data-[status=loaded]:bg-transparent',
				size
			]}
			aria-hidden="true"
		>
			<Avatar.Image class="size-full object-cover" {src} alt="" referrerpolicy="no-referrer" />
			<Avatar.Fallback>{[...name][0]?.toUpperCase()}</Avatar.Fallback>
		</span>
	{/snippet}
</Avatar.Root>
