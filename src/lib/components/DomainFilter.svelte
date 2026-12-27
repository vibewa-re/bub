<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Funnel from '@lucide/svelte/icons/funnel';
	import Globe from '@lucide/svelte/icons/globe';
	import { MediaQuery } from 'svelte/reactivity';
	import { Popover } from 'bits-ui';
	import Drawer from '#lib/components/Drawer.svelte';

	let {
		domains,
		selected,
		onselect
	}: {
		domains: { id: string; hostname: string }[];
		/** The hostname that is filtered by, or '' for all. */
		selected: string;
		onselect: (hostname: string) => void;
	} = $props();

	/** From this many on, looking for one by eye gets slow. */
	const MANY = 8;

	let open = $state(false);
	let search = $state('');
	let shown = $derived(
		domains.filter(({ hostname }) => hostname.includes(search.trim().toLowerCase()))
	);

	const phone = new MediaQuery('width < 40rem');

	function choose(hostname: string) {
		open = false;
		onselect(hostname);
	}
</script>

{#snippet button(props: Record<string, unknown>)}
	<button
		{...props}
		class={['button quiet max-sm:order-1 max-sm:w-11', selected && 'ring-2 ring-blue-bright']}
		aria-label={selected ? `Filter, showing ${selected}` : 'Filter'}
	>
		<Funnel /><span class="max-sm:sr-only">Filter</span>
	</button>
{/snippet}

{#snippet option(label: string, hostname: string)}
	<button
		class="menu-link hover:bg-muted"
		type="button"
		aria-pressed={selected === hostname}
		onclick={() => choose(hostname)}
	>
		<Globe class="text-faded" />
		<span class="truncate">{label}</span>
		{#if selected === hostname}<Check class="ml-auto text-blue-soft" />{/if}
	</button>
{/snippet}

{#snippet options()}
	{#if domains.length >= MANY}
		<input
			class="input mb-1"
			type="search"
			placeholder="Search domains"
			aria-label="Search domains"
			bind:value={search}
		/>
	{/if}
	<div class="grid max-h-80 overflow-y-auto">
		{#if !search}{@render option('All domains', '')}{/if}
		{#each shown as { id, hostname } (id)}
			{@render option(hostname, hostname)}
		{:else}
			<p class="px-2.5 py-2 text-faded">No domains match.</p>
		{/each}
	</div>
{/snippet}

{#if phone.current}
	<Drawer
		title="Filter by domain"
		menu
		bind:open
		onOpenChange={() => (search = '')}
		trigger={button}
	>
		<div class="-mx-2.5">{@render options()}</div>
	</Drawer>
{:else}
	<Popover.Root bind:open onOpenChange={() => (search = '')}>
		<Popover.Trigger>
			{#snippet child({ props })}{@render button(props)}{/snippet}
		</Popover.Trigger>
		<Popover.Portal>
			<Popover.Content class="menu w-72" align="end" sideOffset={8} collisionPadding={8}>
				{@render options()}
			</Popover.Content>
		</Popover.Portal>
	</Popover.Root>
{/if}
