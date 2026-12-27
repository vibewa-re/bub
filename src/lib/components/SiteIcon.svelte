<script lang="ts">
	import Globe from '@lucide/svelte/icons/globe';
	import { MediaQuery } from 'svelte/reactivity';
	import { Avatar } from 'bits-ui';
	import { page } from '$app/state';
	import { siteIconUrl } from '#lib/site-icons.ts';

	let { url, phones = false }: { url: string; phones?: boolean } = $props();

	// Rows on phones have no room to spare for icons, so they don't load them either.
	const wide = new MediaQuery('width >= 40rem', false);

	let source = $derived(page.data.siteIcons ?? 'none');
	let src = $derived(wide.current || phones ? siteIconUrl(url, source) : undefined);
</script>

<!-- Most icons are drawn for light browser tabs, so dark ones would vanish on black. -->
{#if source !== 'none'}
	<Avatar.Root>
		{#snippet child({ props })}
			<span
				{...props}
				class={[
					'grid size-10 flex-none place-items-center rounded-lg border border-line bg-black text-faded data-[status=loaded]:bg-ink',
					!phones && 'max-sm:hidden'
				]}
				aria-hidden="true"
			>
				{#if src}
					<Avatar.Image class="size-6 rounded-sm" {src} alt="" referrerpolicy="no-referrer" />
				{/if}
				<Avatar.Fallback><Globe class="size-5" /></Avatar.Fallback>
			</span>
		{/snippet}
	</Avatar.Root>
{/if}
