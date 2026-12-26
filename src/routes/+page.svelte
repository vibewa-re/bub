<script lang="ts">
	import { resolve } from '$app/paths';
	import Header from '#lib/components/Header.svelte';
	import ShorteningUrl from '#lib/components/ShorteningUrl.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>bub</title>
	<meta name="description" content="Short links on your own domain." />
</svelte:head>

<div class="page">
	<Header>
		{#if data.signedIn}
			<nav class="flex gap-5">
				<a href={resolve('/o')}>Organizations</a>
				<form method="post" action={resolve('/logout')}>
					<button class="text-button">Log out</button>
				</form>
			</nav>
		{:else}
			<a href={resolve('/(auth)/login')}>Log in</a>
		{/if}
	</Header>

	<main class="grid flex-1 grid-rows-[minmax(5rem,1fr)_auto] gap-8 pt-8">
		<ShorteningUrl />
		<div class="flex flex-wrap items-center justify-between gap-x-8 gap-y-5">
			<h1 class="text-2xl font-medium nav:text-4xl">Short links on your own domain.</h1>
			{#if data.canSignUp && !data.signedIn}
				<a class="button" href={resolve('/(auth)/signup')}>Sign up</a>
			{/if}
		</div>
	</main>
</div>
