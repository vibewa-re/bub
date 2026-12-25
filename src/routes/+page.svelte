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
			<nav>
				<a href={resolve('/o')}>Organizations</a>
				<form method="post" action={resolve('/logout')}>
					<button class="text-button">Log out</button>
				</form>
			</nav>
		{:else}
			<a href={resolve('/(auth)/login')}>Log in</a>
		{/if}
	</Header>

	<main>
		<ShorteningUrl />
		<div class="pitch">
			<h1>Short links on your own domain.</h1>
			{#if data.canSignUp && !data.signedIn}
				<a class="button" href={resolve('/(auth)/signup')}>Sign up</a>
			{/if}
		</div>
	</main>
</div>

<style>
	.page {
		display: flex;
		flex-direction: column;
		min-height: 100svh;
		padding: calc(clamp(1.25rem, 2.5vw, 2rem) + var(--safe-top)) var(--gutter)
			max(clamp(1.5rem, 3vw, 2.5rem), var(--safe-bottom));
	}

	main {
		display: grid;
		flex: 1;
		grid-template-rows: minmax(5rem, 1fr) auto;
		gap: clamp(1.75rem, 4svh, 3rem);
		padding-top: 2rem;
	}

	.pitch {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1.25rem 2rem;
	}

	h1 {
		font-size: clamp(1.5rem, 2.6vw, 2.25rem);
		font-weight: 500;
		line-height: 1.15;
	}

	nav {
		display: flex;
		gap: 1.25rem;
	}
</style>
