<script lang="ts">
	import { resolve } from '$app/paths';
	import AuthForm from '#lib/components/AuthForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<AuthForm title="New password" action="Change password" message={form?.message}>
	{#snippet fields()}
		<label class="field">
			New password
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
		{#if data.emailOn}
			<a href={resolve('/(auth)/forgot')}>Ask for a new link</a>
		{/if}
	{/snippet}
</AuthForm>
