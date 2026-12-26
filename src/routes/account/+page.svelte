<script lang="ts">
	import { enhance } from '$app/forms';
	import AppShell from '#lib/components/AppShell.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Account · bub</title>
</svelte:head>

<AppShell>
	<div class="title"><h1>Account</h1></div>

	<form class="form max-w-xl" method="post" {@attach enhance()}>
		<h2>Change password</h2>
		<!-- Tells password managers which saved login to update. -->
		<input type="email" value={data.email} autocomplete="username" readonly hidden />
		<label class="field">
			Current password
			<input type="password" name="current" autocomplete="current-password" required />
		</label>
		<label class="field">
			New password
			<input
				type="password"
				name="new"
				autocomplete="new-password"
				minlength="8"
				maxlength="128"
				aria-describedby="password-hint"
				required
			/>
			<small id="password-hint">At least 8 characters</small>
		</label>
		<p class="error" role="alert">{form?.message ?? ''}</p>
		<button class="button">Change password</button>
		<p role="status">
			{form?.changed ? 'Password changed. Your other devices have been logged out.' : ''}
		</p>
	</form>
</AppShell>
