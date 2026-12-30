<script lang="ts" module>
	import type { Component } from 'svelte';

	export type Filter = {
		key: string;
		label: string;
		icon: Component;
		/** What the search field says while choosing from the options. */
		placeholder: string;
		/** The value that is filtered by, or '' for all. Several are separated by commas. */
		selected: string;
		options: { value: string; label: string; avatar?: string; color?: string }[];
		/** Lets people choose several options, which all have to apply. */
		multiple?: boolean;
		/** Shows people with their picture instead of the filter's icon. */
		people?: boolean;
	};
</script>

<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Funnel from '@lucide/svelte/icons/funnel';
	import { tick, type Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { Popover } from 'bits-ui';
	import Drawer from '#lib/components/Drawer.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';

	let {
		filters,
		title = 'Filter links',
		onselect
	}: {
		filters: Filter[];
		title?: string;
		/** Runs with the chosen value, or '' once a filter is taken off. */
		onselect: (key: string, value: string) => void;
	} = $props();

	/** Searching finds the rest faster than scrolling. */
	const MAX_SHOWN = 100;

	const id = $props.id();
	const phone = new MediaQuery('width < 40rem');

	let open = $state(false);
	/** The filter whose options are listed, or null while choosing a filter. */
	let step = $state<string | null>(null);
	let search = $state('');
	/** The item that Enter chooses. The focus itself never leaves the search field. */
	let active = $state(0);
	let input = $state<HTMLInputElement>();
	let list = $state<HTMLElement>();

	/** How many filters are on. */
	let on = $derived(filters.filter(({ selected }) => selected).length);

	let filter = $derived(filters.find(({ key }) => key === step));
	const matching = <Item extends { label: string }>(items: Item[]) =>
		items.filter(({ label }) => label.toLowerCase().includes(search.trim().toLowerCase()));
	/** The options that are on. */
	const chosen = ({ selected, multiple }: Pick<Filter, 'selected' | 'multiple'>) =>
		multiple ? selected.split(',').filter(Boolean) : [selected];
	let shownFilters = $derived(filter ? [] : matching(filters));
	let matchingOptions = $derived(filter ? matching(filter.options) : []);
	let shownOptions = $derived(matchingOptions.slice(0, MAX_SHOWN));
	let count = $derived(filter ? shownOptions.length : shownFilters.length);

	function go(to: string | null) {
		step = to;
		search = '';
		active = 0;
		input?.focus();
	}

	function reset(opens: boolean) {
		// Not on closing, because the drawer is still visible for a moment then.
		if (opens) go(null);
	}

	function choose(index: number) {
		if (!filter) {
			const next = shownFilters[index];
			if (next) go(next.key);
			return;
		}
		const option = shownOptions[index];
		if (!option) return;
		const on = chosen(filter).includes(option.value);
		if (filter.multiple) {
			// Stays open to choose more.
			const others = chosen(filter).filter((value) => value !== option.value);
			onselect(filter.key, (on ? others : [...others, option.value]).join(','));
			return;
		}
		open = false;
		onselect(filter.key, on ? '' : option.value);
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		if (event.key === 'Enter') choose(active);
		else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			if (count > 0) active = (active + (event.key === 'ArrowDown' ? 1 : count - 1)) % count;
			void tick().then(() =>
				list?.querySelector('[data-highlighted]')?.scrollIntoView({ block: 'nearest' })
			);
		} else if (event.key === 'Backspace' && filter && !search) go(null);
		else return;
		event.preventDefault();
	}
</script>

{#snippet button(props: Record<string, unknown>)}
	<button
		{...props}
		class={['button quiet max-sm:order-1 max-sm:w-11', on > 0 && 'ring-2 ring-blue-bright']}
		aria-label={on > 0 ? `Filter, ${on} on` : 'Filter'}
	>
		<Funnel /><span class="max-sm:sr-only">Filter</span>
	</button>
{/snippet}

{#snippet item(index: number, selected: boolean, content: Snippet)}
	<button
		id="{id}-{index}"
		class="menu-link"
		type="button"
		role="option"
		tabindex="-1"
		aria-selected={selected}
		data-highlighted={active === index ? '' : undefined}
		onpointermove={() => (active = index)}
		onclick={() => choose(index)}
	>
		{@render content()}
	</button>
{/snippet}

{#snippet menu()}
	<!-- Pressing anything in here leaves the focus in the search field. -->
	<div
		class="max-sm:pt-1.5"
		role="presentation"
		onmousedown={(event) => {
			if (event.target !== input) event.preventDefault();
		}}
	>
		<div class="mb-2 flex items-center gap-1">
			{#if filter}
				<button
					class="icon"
					type="button"
					aria-label="Back to all filters"
					onclick={() => go(null)}
				>
					<ChevronLeft />
				</button>
			{/if}
			<input
				class="input flex-1"
				type="text"
				role="combobox"
				placeholder={filter?.placeholder ?? 'Filter by…'}
				aria-label={filter?.placeholder ?? 'Filter by'}
				aria-expanded="true"
				aria-controls="{id}-list"
				aria-activedescendant={count > 0 ? `${id}-${active}` : undefined}
				autocapitalize="none"
				autocomplete="off"
				spellcheck="false"
				bind:this={input}
				bind:value={search}
				oninput={() => (active = 0)}
				{onkeydown}
			/>
		</div>
		<div
			id="{id}-list"
			class="grid max-h-80 overflow-y-auto"
			role="listbox"
			aria-label={filter?.label ?? 'Filters'}
			aria-multiselectable={filter?.multiple}
			bind:this={list}
		>
			{#if filter}
				{#each shownOptions as { value, label, avatar, color }, index (value)}
					{#snippet content()}
						{#if filter.people}
							<UserAvatar class="size-5 text-xs" name={label} src={avatar} />
						{:else if color}
							<span class="mx-1 size-3 flex-none rounded-full" style:background={color}></span>
						{:else}
							<filter.icon class="text-faded" />
						{/if}
						<span class="truncate">{label}</span>
						{#if chosen(filter).includes(value)}<Check class="ml-auto text-blue-soft" />{/if}
					{/snippet}
					{@render item(index, chosen(filter).includes(value), content)}
				{/each}
			{:else}
				{#each shownFilters as { key, label, icon: Icon, selected, multiple, options }, index (key)}
					{#snippet content()}
						<Icon class="text-faded" />
						{label}
						<span class="ml-auto min-w-0 truncate pl-2 text-sm font-normal text-faded">
							{options
								.filter(({ value }) => chosen({ selected, multiple }).includes(value))
								.map(({ label }) => label)
								.join(', ')}
						</span>
						<ChevronRight class="text-faded" />
					{/snippet}
					{@render item(index, selected !== '', content)}
				{/each}
			{/if}
		</div>
		{#if count === 0}
			<p class="px-2.5 py-2 text-faded" role="status">Nothing matches.</p>
		{:else if matchingOptions.length > MAX_SHOWN}
			<p class="px-2.5 py-2 text-sm text-faded">
				Search to find {matchingOptions.length - MAX_SHOWN} more.
			</p>
		{/if}
	</div>
{/snippet}

{#if phone.current}
	<Drawer {title} menu bind:open onOpenChange={reset} trigger={button}>
		{@render menu()}
	</Drawer>
{:else}
	<Popover.Root bind:open onOpenChange={reset}>
		<Popover.Trigger>
			{#snippet child({ props })}{@render button(props)}{/snippet}
		</Popover.Trigger>
		<Popover.Portal>
			<Popover.Content class="menu w-72" align="end" sideOffset={8} collisionPadding={8}>
				{@render menu()}
			</Popover.Content>
		</Popover.Portal>
	</Popover.Root>
{/if}
