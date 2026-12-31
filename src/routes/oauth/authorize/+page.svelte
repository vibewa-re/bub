<script lang="ts">
	import { untrack } from 'svelte';
	import { levelLabels, scopeLevels, withinRole } from '#lib/api/keys.ts';
	import Select from '#lib/components/Select.svelte';
	import SplitPage from '#lib/components/SplitPage.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let organization = $state(untrack(() => data.organizations[0]?.slug ?? ''));
	let chosen = $derived(data.organizations.find(({ slug }) => slug === organization));
	/** What the app could do in the chosen organization, which depends on the role there. */
	let levels = $derived(chosen ? scopeLevels(withinRole(data.scopes, chosen.role)) : []);
</script>

<SplitPage title="Connect">
	<p class="wrap-anywhere">
		<strong>{data.app.name}</strong> wants to use bub in your name.
		{#if data.app.owner}
			It is an app of {data.app.owner}.
		{/if}
	</p>
	{#if !data.app.owner}
		<p class="box wrap-anywhere">
			{#if data.app.selfRegistered}
				This app registered itself, so its name is all bub knows about it.
			{:else}
				This app belongs to an organization that you aren't a member of, so its name is all bub
				knows about it.
			{/if}
			Only go on if you were just connecting it yourself.
		</p>
	{/if}
	<p class="wrap-anywhere">Afterwards you are sent to <strong>{data.sendsTo}</strong>.</p>

	<!-- Without `enhance`, because the answer leads to the app, which can be another program. -->
	<form class="form" method="post">
		{#if chosen}
			<label class="field">
				Organization
				{#if data.organizations.length > 1}
					<Select
						name="organization"
						options={data.organizations.map(({ slug, name }) => ({ value: slug, label: name }))}
						bind:value={organization}
					/>
				{:else}
					<input type="hidden" name="organization" value={organization} />
					<strong>{chosen.name}</strong>
				{/if}
			</label>
			<div class="grid gap-1">
				<h2>What it can do there</h2>
				<ul class="grid gap-0.5">
					{#each levels as { area, label, level } (area)}
						<li>{label}: {levelLabels[level].toLowerCase()}</li>
					{/each}
				</ul>
				<p class="hint">
					Never more than you can as {chosen.role === 'viewer' ? 'a' : 'an'}
					{chosen.role}, and only while you are a member. You can take it back on your account page.
				</p>
			</div>
		{:else}
			<p>You aren't a member of any organization yet, so there is nothing to connect it to.</p>
		{/if}
		<p class="error" role="alert">{form?.message ?? ''}</p>
		<div class="actions">
			{#if chosen}<button class="button" name="decision" value="allow">Allow</button>{/if}
			<button class="button quiet" name="decision" value="deny">
				{chosen ? 'Deny' : 'Go back to the app'}
			</button>
		</div>
	</form>
	<p class="hint wrap-anywhere">You are logged in as {data.email}.</p>
</SplitPage>
