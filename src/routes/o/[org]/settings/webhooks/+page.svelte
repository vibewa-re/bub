<script lang="ts">
	import Webhook from '@lucide/svelte/icons/webhook';
	import { resolve } from '$app/paths';
	import CopyField from '#lib/components/CopyField.svelte';
	import FormDialog from '#lib/components/FormDialog.svelte';
	import WebhookForm from '#lib/components/WebhookForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let creating = $state(false);
	// Emptied when the dialog opens or closes, so an error only shows up where it belongs.
	let message = $derived(form?.message);
</script>

<svelte:head>
	<title>Webhooks · bub</title>
</svelte:head>

<div class="title">
	<h1>Webhooks</h1>
	<FormDialog
		title="New webhook"
		short="New"
		bind:open={creating}
		onOpenChange={() => (message = undefined)}
	>
		<WebhookForm
			action="?/create"
			submit="Create webhook"
			{message}
			onsaved={() => (creating = false)}
		/>
	</FormDialog>
</div>

<p class="mb-6 max-w-2xl">
	bub sends a request to a webhook as soon as something happens to the links of {data.org.name}, so
	that other programs can react to it.
</p>

<!-- On the page and not in a dialog, so that it is also there without JavaScript. -->
{#if form?.secret}
	<div class="box mb-6 grid max-w-2xl gap-3" role="status">
		<p>
			<strong>Copy the signing secret now.</strong> bub won't show it again. The receiver needs it to
			check that requests come from bub.
		</p>
		<CopyField value={form.secret} label="Signing secret" />
	</div>
{/if}

{#if data.webhooks.length > 0}
	<ul class="rows">
		{#each data.webhooks as webhook (webhook.id)}
			<li>
				<span class="tile -mr-1"><Webhook class="size-5" /></span>
				<div class="grid min-w-0 flex-1 leading-snug wrap-anywhere">
					<a
						class="name"
						href={resolve('/o/[org]/settings/webhooks/[webhook]', {
							org: data.org.slug,
							webhook: webhook.id
						})}
					>
						{webhook.name}
					</a>
					<span class="text-sm">{webhook.url}</span>
					<span class="text-sm text-faded">{webhook.events.join(', ')}</span>
				</div>
				{#if webhook.disabledAt}
					<span class="badge text-faded">Off</span>
				{:else if webhook.failures > 0}
					<span class="badge text-red">Failing</span>
				{/if}
			</li>
		{/each}
	</ul>
{:else}
	<p class="rounded-xl border border-line bg-field px-4 py-8 text-center">No webhooks yet.</p>
{/if}
