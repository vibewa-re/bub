<script lang="ts">
	import Globe from '@lucide/svelte/icons/globe';
	import { MediaQuery } from 'svelte/reactivity';
	import { Avatar } from 'bits-ui';

	let { url }: { url: string } = $props();

	// Phones have no room to spare for icons, so they don't load them either.
	const wide = new MediaQuery('width >= 40rem', false);

	/** Names inside a local network have no public icon, and nobody else needs to hear of them. */
	let src = $derived.by(() => {
		const host = URL.parse(url)?.hostname ?? '';
		const isPublic =
			/\.[a-z][a-z\d-]+$/i.test(host) && !/\.(local|localhost|internal|lan|test)$/.test(host);
		return isPublic && wide.current
			? `https://www.google.com/s2/favicons?sz=64&domain=${encodeURIComponent(host)}`
			: undefined;
	});
</script>

<Avatar.Root>
	{#snippet child({ props })}
		<span
			{...props}
			class="grid size-10 max-sm:hidden flex-none place-items-center rounded-lg border border-line bg-black text-faded"
			aria-hidden="true"
		>
			{#if src}
				<Avatar.Image class="size-6 rounded-sm" {src} alt="" referrerpolicy="no-referrer" />
			{/if}
			<Avatar.Fallback><Globe class="size-5" /></Avatar.Fallback>
		</span>
	{/snippet}
</Avatar.Root>
