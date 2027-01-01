<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import Checkbox from '#lib/components/Checkbox.svelte';
	import {
		eventLabels,
		MAX_WEBHOOK_NAME_LENGTH,
		webhookEvents,
		type WebhookEvent
	} from '#lib/webhooks.ts';

	let {
		action,
		submit,
		initial = { name: '', url: '', events: ['link.created', 'link.updated', 'link.deleted'] },
		message,
		onsaved
	}: {
		action: string;
		/** What the button says. */
		submit: string;
		initial?: { name: string; url: string; events: WebhookEvent[] };
		/** Why it couldn't be saved. */
		message?: string;
		onsaved: () => void;
	} = $props();

	let name = $state(untrack(() => initial.name));
	let url = $state(untrack(() => initial.url));
	let chosen = $state(
		untrack(() =>
			Object.fromEntries(webhookEvents.map((event) => [event, initial.events.includes(event)]))
		) as Record<WebhookEvent, boolean>
	);
</script>

<form
	class="form"
	method="post"
	{action}
	{@attach enhance(() => async ({ result, update }) => {
		await update({ reset: false, navigate: false });
		if (result.type === 'success') onsaved();
	})}
>
	<label class="field">
		Name
		<input
			name="name"
			placeholder="Automation"
			maxlength={MAX_WEBHOOK_NAME_LENGTH}
			autocomplete="off"
			bind:value={name}
			required
		/>
	</label>
	<label class="field">
		URL
		<input
			name="url"
			inputmode="url"
			placeholder="https://example.com/webhook"
			autocapitalize="none"
			autocomplete="off"
			spellcheck="false"
			bind:value={url}
			required
		/>
	</label>
	<fieldset class="grid gap-1">
		<legend class="mb-1 font-medium">When to send something</legend>
		{#each webhookEvents as event (event)}
			<Checkbox name="event-{event}" bind:checked={chosen[event]}>
				{eventLabels[event]}
				<small class="hint block"><code>{event}</code></small>
			</Checkbox>
		{/each}
	</fieldset>
	<p class="error" role="alert">{message ?? ''}</p>
	<button class="button">{submit}</button>
</form>
