<script lang="ts">
	import EllipsisVertical from '@lucide/svelte/icons/ellipsis-vertical';
	import type { Component } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { DropdownMenu } from 'bits-ui';
	import Drawer from '#lib/components/Drawer.svelte';
	import Tooltip from '#lib/components/Tooltip.svelte';

	type Action = { icon: Component; label: string; danger?: boolean; run: () => void };

	let { label, title, actions }: { label: string; title: string; actions: Action[] } = $props();

	let open = $state(false);
	const phone = new MediaQuery('width < 40rem');
</script>

<!-- A menu next to its button, or a drawer within reach of the thumb on phones. -->
{#if phone.current}
	<Drawer {title} bind:open>
		{#snippet trigger(props)}
			<button {...props} class="icon -mr-2 text-faded hover:text-ink" aria-label={label}>
				<EllipsisVertical class="size-5" />
			</button>
		{/snippet}
		<div class="-mx-2 grid gap-1">
			{#each actions as { icon: Icon, label, danger, run } (label)}
				<button
					class={['menu-link py-3.5 text-lg', danger && 'text-red']}
					type="button"
					onclick={() => {
						open = false;
						run();
					}}
				>
					<Icon />{label}
				</button>
			{/each}
		</div>
	</Drawer>
{:else}
	<DropdownMenu.Root bind:open>
		<Tooltip text="More actions">
			{#snippet trigger(props)}
				<DropdownMenu.Trigger
					{...props}
					class="icon -mr-2 text-faded hover:text-ink data-[state=open]:bg-white/10 data-[state=open]:text-ink"
					aria-label={label}
				>
					<EllipsisVertical class="size-5" />
				</DropdownMenu.Trigger>
			{/snippet}
		</Tooltip>
		<DropdownMenu.Portal>
			<DropdownMenu.Content class="menu w-44" align="end" sideOffset={4} preventScroll={false}>
				{#each actions as { icon: Icon, label, danger, run } (label)}
					<DropdownMenu.Item
						class={['menu-link cursor-pointer', danger && 'text-red']}
						onSelect={run}
					>
						<Icon />{label}
					</DropdownMenu.Item>
				{/each}
			</DropdownMenu.Content>
		</DropdownMenu.Portal>
	</DropdownMenu.Root>
{/if}
