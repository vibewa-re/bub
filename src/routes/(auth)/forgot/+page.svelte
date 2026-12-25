<script lang="ts">
	import { resolve } from '$app/paths';
	import AuthForm from '#lib/components/AuthForm.svelte';
	import SplitPage from '#lib/components/SplitPage.svelte';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

{#if form?.sentTo}
	<SplitPage title="Check your inbox">
		<p>
			If <strong>{form.sentTo}</strong> has an account, we sent it a link to choose a new password.
		</p>
		<p><a href={resolve('/(auth)/login')}>Back to log in</a></p>
	</SplitPage>
{:else}
	<AuthForm title="Forgot password" action="Send link" message={form?.message}>
		{#snippet fields()}
			<label class="field">
				Email
				<input
					type="email"
					name="email"
					value={form?.email ?? ''}
					autocomplete="username"
					required
				/>
			</label>
		{/snippet}
		{#snippet alternative()}
			<a href={resolve('/(auth)/login')}>Back to log in</a>
		{/snippet}
	</AuthForm>
{/if}
