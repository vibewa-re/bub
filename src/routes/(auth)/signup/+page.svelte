<script lang="ts">
	import { resolve } from '$app/paths';
	import AuthForm from '#lib/components/AuthForm.svelte';
	import SplitPage from '#lib/components/SplitPage.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let otherPage = $derived(
		data.invite ? resolve(`/(auth)/login?invite=${data.invite.id}`) : resolve('/(auth)/login')
	);
</script>

{#if form?.sentTo}
	<SplitPage title="Check your inbox">
		<p>We sent a link to <strong>{form.sentTo}</strong>. Open it to finish signing up.</p>
		<p>Nothing there? <a href={otherPage}>Log in</a> to get a new link.</p>
	</SplitPage>
{:else if data.canSignUp}
	<AuthForm title="Sign up" message={form?.message}>
		{#snippet fields()}
			<label class="field">
				Name
				<input name="name" value={form?.name ?? ''} autocomplete="name" required />
			</label>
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
				<input
					type="password"
					name="password"
					autocomplete="new-password"
					minlength="8"
					maxlength="128"
					aria-describedby="password-hint"
					required
				/>
				<small id="password-hint">At least 8 characters</small>
			</label>
		{/snippet}
		{#snippet alternative()}
			Already have an account? <a href={otherPage}>Log in</a>
		{/snippet}
	</AuthForm>
{:else}
	<SplitPage title="Sign up">
		<p>You need an invitation link to sign up here.</p>
		<p>Already have an account? <a href={otherPage}>Log in</a></p>
	</SplitPage>
{/if}
