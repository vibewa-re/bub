<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import AuthForm from '#lib/components/AuthForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let otherPage = $derived(
		data.invite ? resolve(`/(auth)/signup?invite=${data.invite.id}`) : resolve('/(auth)/signup')
	);

	// Set when a verification link brought someone here without signing them in.
	let linkFailed = $derived(page.url.searchParams.has('error'));
	let message = $derived(
		form?.message ??
			(linkFailed ? 'That link has expired or is invalid. Log in to get a new one.' : undefined)
	);
</script>

<AuthForm title="Log in" {message}>
	{#snippet fields()}
		{#if page.url.searchParams.has('reset') && !message}
			<p role="status">Your password is changed. Log in with the new one.</p>
		{:else if page.url.searchParams.has('confirm') && !message}
			<p role="status">
				Log in with your old email address first. Then open the link again to confirm the new one.
			</p>
		{/if}
		<label class="field">
			Email
			<input
				type="email"
				name="email"
				value={form?.email ?? data.invite?.email ?? ''}
				autocomplete="username"
				required
			/>
		</label>
		<label class="field">
			Password
			<input type="password" name="password" autocomplete="current-password" required />
		</label>
		{#if data.emailOn}
			<a href={resolve('/(auth)/forgot')}>Forgot your password?</a>
		{/if}
	{/snippet}
	{#snippet alternative()}
		{#if data.canSignUp}
			No account yet? <a href={otherPage}>Sign up</a>
		{:else}
			No account yet? Ask for an invitation link.
		{/if}
	{/snippet}
</AuthForm>
