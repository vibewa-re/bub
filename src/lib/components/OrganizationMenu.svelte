<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Plus from '@lucide/svelte/icons/plus';
	import { DropdownMenu } from 'bits-ui';
	import { resolve } from '$app/paths';
	import OrganizationIcon from '#lib/components/OrganizationIcon.svelte';

	type Organization = { name: string; slug: string; icon?: string };

	let {
		current,
		organizations,
		canCreate
	}: { current: Organization; organizations: Organization[]; canCreate: boolean } = $props();
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		aria-label="{current.name}, switch organization"
		class="mb-2 flex w-full items-center gap-2.5 rounded-lg bg-white/10 p-1.5 text-left leading-tight hover:bg-white/20 data-[state=open]:bg-white/20"
	>
		<OrganizationIcon class="size-8 text-lg" name={current.name} src={current.icon} />
		<span class="flex-1 truncate font-semibold">{current.name}</span>
		<ChevronDown class="size-5 flex-none" />
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			class="menu max-h-(--bits-dropdown-menu-content-available-height) w-(--bits-dropdown-menu-anchor-width) overflow-y-auto"
			align="start"
			sideOffset={4}
			collisionPadding={8}
			preventScroll={false}
		>
			{#each organizations as { name, slug, icon } (slug)}
				<DropdownMenu.Item>
					{#snippet child({ props })}
						<a
							{...props}
							class="menu-link"
							href={resolve('/o/[org]', { org: slug })}
							aria-current={slug === current.slug ? 'true' : undefined}
						>
							<OrganizationIcon class="size-6 text-sm" {name} src={icon} />
							<span class="truncate">{name}</span>
						</a>
					{/snippet}
				</DropdownMenu.Item>
			{/each}
			{#if canCreate}
				<DropdownMenu.Separator class="my-1 border-t border-line" />
				<DropdownMenu.Item>
					{#snippet child({ props })}
						<a {...props} class="menu-link" href={resolve('/new')}><Plus />New organization</a>
					{/snippet}
				</DropdownMenu.Item>
			{/if}
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
