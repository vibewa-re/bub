<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import AuthForm from '#lib/components/AuthForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let recovery = $derived(page.url.searchParams.has('recovery'));
	// What the other pages of logging in have to know as well, to end up in the same place.
	let next = $derived(page.url.searchParams.get('next'));
	let invite = $derived(
		data.invite ? `invite=${data.invite.id}` : next ? `next=${encodeURIComponent(next)}` : ''
	);
</script>

<AuthForm title="One more step" action="Log in" message={form?.message}>
	{#snippet fields()}
		{#if recovery}
			<label class="field">
				Recovery code
				<input
					name="code"
					autocomplete="off"
					autocapitalize="none"
					spellcheck="false"
					aria-describedby="code-hint"
					required
				/>
				<small id="code-hint">
					One of the codes you saved when you turned on two-factor authentication. Each works once.
				</small>
			</label>
		{:else}
			<label class="field">
				Code
				<input
					name="code"
					inputmode="numeric"
					autocomplete="one-time-code"
					aria-describedby="code-hint"
					required
				/>
				<small id="code-hint">The 6 digits from your authenticator app</small>
			</label>
		{/if}
	{/snippet}
	{#snippet alternative()}
		{#if recovery}
			<a href={resolve(`/(auth)/login/code?${invite}`)}>Use your authenticator app</a>
		{:else}
			Can't use your app?
			<a href={resolve(`/(auth)/login/code?recovery&${invite}`)}>Enter a recovery code</a>
		{/if}
		· <a href={resolve(`/(auth)/login?${invite}`)}>Start over</a>
	{/snippet}
</AuthForm>
