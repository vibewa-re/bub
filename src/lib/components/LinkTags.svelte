<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Tag } from '#lib/labels.ts';

	let { tags, org }: { tags: Tag[]; org: string } = $props();
</script>

<!-- The tags of a link. Each leads to all links that have it. -->
<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved, with a filter added -->
{#each tags as { id, name, color } (id)}
	<a
		class="tag"
		style:--tag="var(--color-tag-{color})"
		href="{resolve('/o/[org]', { org })}?tag={id}"
		title="Links tagged {name}"
	>
		<span class="truncate">{name}</span>
	</a>
{/each}
