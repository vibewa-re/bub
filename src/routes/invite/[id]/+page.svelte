<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import SplitPage from '#lib/components/SplitPage.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let { id, email, role, organization } = $derived(data.invitation);
	let article = $derived(role === 'viewer' ? 'a' : 'an');
</script>

<SplitPage title="Invitation">
	<p>Join <strong>{organization}</strong> as {article} {role}.</p>

	{#if data.userEmail === null}
		<p>The invitation is for {email}.</p>
		<div class="choices">
			<a class="button" href={resolve(`/(auth)/signup?invite=${id}`)}>Sign up</a>
			<a href={resolve(`/(auth)/login?invite=${id}`)}>Log in</a>
		</div>
	{:else if data.userEmail === email}
		<form class="form" method="post" {@attach enhance()}>
			<p class="error" role="alert">{form?.message ?? ''}</p>
			<button class="button">Join</button>
		</form>
	{:else}
		<p>The invitation is for {email}, but you're logged in as {data.userEmail}.</p>
		<form method="post" action={resolve('/logout')}>
			<button class="button">Log out</button>
		</form>
	{/if}
</SplitPage>

<style>
	p {
		overflow-wrap: anywhere;
	}

	.choices {
		display: flex;
		gap: 1.5rem;
		align-items: center;
	}
</style>
