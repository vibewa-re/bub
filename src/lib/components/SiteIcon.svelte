<script lang="ts">
	import Archive from '@lucide/svelte/icons/archive';
	import Globe from '@lucide/svelte/icons/globe';
	import Mail from '@lucide/svelte/icons/mail';
	import Phone from '@lucide/svelte/icons/phone';
	import { MediaQuery } from 'svelte/reactivity';
	import { Avatar } from 'bits-ui';
	import { page } from '$app/state';
	import { siteIconUrl } from '#lib/site-icons.ts';

	let {
		url,
		phones = false,
		archived = false,
		small = false
	}: {
		url: string;
		phones?: boolean;
		/** Shows that instead, also where sites' icons are turned off. */
		archived?: boolean;
		/** To go along with a line of text, where something always has to be in front of it. */
		small?: boolean;
	} = $props();

	// Rows on phones have no room to spare for icons, so they don't load them either.
	const wide = new MediaQuery('width >= 40rem', false);

	let source = $derived(page.data.siteIcons ?? 'none');
	let src = $derived(wide.current || phones ? siteIconUrl(url, source) : undefined);
	/** For what has no icon of its own: email addresses, phone numbers and some sites. */
	let Icon = $derived(url.startsWith('mailto:') ? Mail : url.startsWith('tel:') ? Phone : Globe);
</script>

<!-- Most icons are drawn for light browser tabs, so dark ones would vanish on black. -->
{#if archived}
	<span
		class={[
			'grid size-9 flex-none place-items-center rounded-lg border border-line bg-black text-faded',
			!phones && 'max-sm:hidden'
		]}
		aria-hidden="true"
	>
		<Archive class="size-5" />
	</span>
	<span class="sr-only">Archived</span>
{:else if small && !src}
	<Icon class="size-4 text-faded" aria-hidden="true" />
{:else if source !== 'none'}
	<Avatar.Root>
		{#snippet child({ props })}
			<span
				{...props}
				class={[
					'grid flex-none place-items-center data-[status=loaded]:bg-ink',
					small
						? 'size-4 rounded-sm text-faded'
						: 'size-9 rounded-lg border border-line bg-black text-faded',
					!phones && 'max-sm:hidden'
				]}
				aria-hidden="true"
			>
				{#if src}
					<Avatar.Image
						class={small ? 'size-4 rounded-sm' : 'size-6 rounded-sm'}
						{src}
						alt=""
						referrerpolicy="no-referrer"
					/>
				{/if}
				<Avatar.Fallback><Icon class={small ? 'size-4' : 'size-5'} /></Avatar.Fallback>
			</span>
		{/snippet}
	</Avatar.Root>
{/if}
