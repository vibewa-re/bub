<script lang="ts">
	import AuthForm from '#lib/components/AuthForm.svelte';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

<AuthForm title="New organization" action="Create" message={form?.message}>
	{#snippet fields()}
		<label class="field">
			Name
			<input name="name" autocomplete="organization" maxlength="100" required />
		</label>
	{/snippet}
</AuthForm>
