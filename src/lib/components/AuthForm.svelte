<script lang="ts">
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import SplitPage from './SplitPage.svelte';

	let {
		title,
		action = title,
		message,
		fields,
		other,
		alternative
	}: {
		title: string;
		action?: string;
		message?: string;
		fields: Snippet;
		/** Another way to do the same, below the form. */
		other?: Snippet;
		alternative?: Snippet;
	} = $props();

	let pending = $state(false);
</script>

<SplitPage {title}>
	<form
		class="form"
		method="post"
		{@attach enhance(() => {
			pending = true;
			return async ({ update }) => {
				await update();
				pending = false;
			};
		})}
	>
		{@render fields()}
		<p class="error" role="alert">{message ?? ''}</p>
		<button class="button" disabled={pending}>{action}</button>
	</form>
	{@render other?.()}
	{#if alternative}<p>{@render alternative()}</p>{/if}
</SplitPage>
