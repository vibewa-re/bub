<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import SplitPage from '#lib/components/SplitPage.svelte';
</script>

<SplitPage title={String(page.status)}>
	<p>{page.error?.message}</p>
	<p><a href={resolve('/')}>Go to the homepage</a></p>
</SplitPage>
