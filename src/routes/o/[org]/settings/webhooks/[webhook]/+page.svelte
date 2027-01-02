<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Send from '@lucide/svelte/icons/send';
	import Trash from '@lucide/svelte/icons/trash';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import ActionMenu from '#lib/components/ActionMenu.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import CopyField from '#lib/components/CopyField.svelte';
	import Drawer from '#lib/components/Drawer.svelte';
	import Pagination from '#lib/components/Pagination.svelte';
	import Select from '#lib/components/Select.svelte';
	import WebhookForm from '#lib/components/WebhookForm.svelte';
	import { RAW_WEBHOOK_DOCS, WEBHOOK_DOCS } from '#lib/docs.ts';
	import { saving } from '#lib/saving.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import {
		eventLabels,
		MAX_FAILURES,
		webhookEvents,
		type DeliveryState,
		type WebhookEvent
	} from '#lib/webhooks.ts';
	import { webhookSamples, type SampleLanguage } from '#lib/webhook-samples.ts';
	import type { PageProps } from './$types';

	let { data, form, params }: PageProps = $props();

	let webhook = $derived(data.webhook);

	const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
	const time = new Intl.DateTimeFormat('en', {
		dateStyle: 'medium',
		timeStyle: 'medium',
		timeZone: 'UTC'
	});
	const states: Record<DeliveryState, { label: string; look: string }> = {
		delivered: { label: 'Delivered', look: 'text-green' },
		waiting: { label: 'Waiting', look: 'text-faded' },
		retrying: { label: 'Trying again', look: 'text-yellow' },
		failed: { label: 'Failed', look: 'text-red' },
		canceled: { label: 'Not sent', look: 'text-faded' }
	};
	const eventOptions = webhookEvents.map((value) => ({ value, label: eventLabels[value] }));

	let editing = $state(false);
	let testing = $state(false);
	let sending = $state(false);
	let replacing = $state(false);
	let deleting = $state(false);
	let sample = $state<WebhookEvent>('link.created');
	// Emptied when a dialog opens or closes, so an error only shows up where it belongs.
	let message = $derived(form?.message);

	let language = $state<SampleLanguage>('javascript');
	let code = $derived(webhookSamples.find(({ value }) => value === language)?.code ?? '');
	let instructions = $derived(
		[
			`Write a receiver for the webhook "${webhook.name}" of bub, a link shortener.`,
			`It is served at ${webhook.url} and gets these events: ${webhook.events.join(', ')}.`,
			`Read ${RAW_WEBHOOK_DOCS} first and follow it.`,
			'Read the secret from the environment variable BUB_WEBHOOK_SECRET, verify the signature of ' +
				'every request, and test that with the example there.'
		].join('\n')
	);

	const pretty = (body: string) => JSON.stringify(JSON.parse(body), null, 2);
</script>

<svelte:head>
	<title>{webhook.name} · bub</title>
</svelte:head>

<a class="quiet-link mb-2" href={resolve('/o/[org]/settings/webhooks', { org: params.org })}>
	<ChevronLeft />Webhooks
</a>

<div class="title">
	<h1>{webhook.name}</h1>
	<div class="actions">
		<button
			class="button"
			onclick={() => {
				message = undefined;
				testing = true;
			}}
		>
			<Send />Send test
		</button>
		<ActionMenu
			label="Actions for {webhook.name}"
			title={webhook.name}
			actions={[
				{
					icon: Pencil,
					label: 'Edit',
					run: () => {
						message = undefined;
						editing = true;
					}
				},
				{ icon: KeyRound, label: 'Replace secret', run: () => (replacing = true) },
				{ icon: Trash, label: 'Delete', danger: true, run: () => (deleting = true) }
			]}
		/>
	</div>
</div>

<div class="grid gap-1 wrap-anywhere">
	<p>{webhook.url}</p>
	<p class="text-sm">{webhook.events.map((event) => eventLabels[event]).join(' · ')}</p>
	<p class="text-sm text-faded">
		Created {webhook.creator ? `by ${webhook.creator} ` : ''}on {day.format(webhook.createdAt)}
	</p>
</div>

<!-- On the page and not in a dialog, so that it is also there without JavaScript. -->
{#if form?.secret}
	<div class="box mt-6 grid max-w-2xl gap-3" role="status">
		<p><strong>Copy the new signing secret now.</strong> bub won't show it again.</p>
		<CopyField value={form.secret} label="Signing secret" />
	</div>
{/if}

<div class="box mt-6 flex max-w-2xl flex-wrap items-center justify-between gap-3">
	<p class="min-w-0 flex-1">
		{#if webhook.disabledAt && webhook.failures >= MAX_FAILURES}
			<strong>Off since {day.format(webhook.disabledAt)}.</strong> bub turned this webhook off,
			because the last {webhook.failures} events never arrived.
		{:else if webhook.disabledAt}
			<strong>Off since {day.format(webhook.disabledAt)}.</strong> Events from this time aren't sent later.
		{:else if webhook.failures > 0}
			<strong>On, but failing.</strong> The last {webhook.failures === 1
				? 'event'
				: `${webhook.failures} events`} never arrived. After {MAX_FAILURES} in a row, bub turns this webhook
			off.
		{:else}
			<strong>On.</strong> Events are sent as they happen.
		{/if}
	</p>
	<form
		method="post"
		action={webhook.disabledAt ? '?/on' : '?/off'}
		{@attach saving(webhook.disabledAt ? 'Webhook turned on' : 'Webhook turned off')}
	>
		<button class="button quiet">{webhook.disabledAt ? 'Turn on' : 'Turn off'}</button>
	</form>
</div>

<section class="section">
	<h2>Recent deliveries</h2>
	{#if data.deliveries.length > 0}
		<div>
			<ul class="rows">
				{#each data.deliveries as delivery (delivery.id)}
					<li>
						<details class="min-w-0 flex-1">
							<summary class="cursor-pointer leading-snug">
								<strong class={states[delivery.state].look}>{states[delivery.state].label}</strong>
								<code class="text-sm">{delivery.event}</code>
								{#if delivery.test}<span class="text-sm text-faded">Test</span>{/if}
								<span class="text-sm text-faded">{time.format(delivery.createdAt)} UTC</span>
							</summary>
							<div class="grid gap-3 py-3 text-sm">
								{#if delivery.attempts > 0}
									<p class="wrap-anywhere">
										{delivery.error ?? `Answered with ${delivery.status}`} ·
										{delivery.attempts === 1 ? '1 try' : `${delivery.attempts} tries`}
										{#if delivery.nextAttemptAt}
											· next one at {time.format(delivery.nextAttemptAt)} UTC
										{/if}
									</p>
								{/if}
								<h3 class="font-medium">Request</h3>
								<pre class="box max-h-96 overflow-auto font-mono">{pretty(delivery.body)}</pre>
								{#if delivery.response}
									<h3 class="font-medium">Answer</h3>
									<pre
										class="box max-h-96 overflow-auto font-mono whitespace-pre-wrap wrap-anywhere">{delivery.response}</pre>
								{/if}
							</div>
						</details>
					</li>
				{/each}
			</ul>
			<Pagination {...data.paging} noun="event" />
		</div>
	{:else}
		<p class="rounded-xl border border-line bg-field px-4 py-8 text-center">Nothing sent yet.</p>
	{/if}
</section>

<section class="section max-w-2xl grid-cols-[minmax(0,1fr)]">
	<h2>Verify requests</h2>
	<p>
		Anyone can send something to the receiver. Only what is signed with the secret comes from bub,
		so check that before acting on it, with this code or a library for
		<a href="https://www.standardwebhooks.com" target="_blank" rel="noreferrer">
			Standard Webhooks
		</a>.
	</p>
	<div class="max-w-xs">
		<Select name="language" label="Language" options={webhookSamples} bind:value={language} />
	</div>
	<div class="flex items-start gap-2 rounded-lg border border-field-line bg-black py-2 pr-2 pl-3">
		<pre class="max-h-96 min-w-0 flex-1 overflow-auto py-0.5 font-mono text-sm"><code>{code}</code
			></pre>
		<CopyButton
			icon
			class="icon my-0 size-7 flex-none text-faded hover:text-ink"
			value={code}
			label="code"
		/>
	</div>
	<div class="box flex flex-wrap items-center justify-between gap-3">
		<p class="min-w-0 flex-1 basis-60">
			<strong>Using an AI agent?</strong> Give it these instructions to write the receiver. They
			don't contain the secret.
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- leads to another site -->
			<a href={WEBHOOK_DOCS} target="_blank" rel="noreferrer">Read the documentation</a>
		</p>
		<CopyButton class="button quiet" value={instructions} label="instructions for an AI agent" />
	</div>
</section>

<Drawer title="Edit webhook" bind:open={editing}>
	<WebhookForm
		action="?/save"
		submit="Save changes"
		initial={webhook}
		{message}
		onsaved={() => {
			editing = false;
			toast('Webhook saved');
		}}
	/>
</Drawer>

<Drawer title="Send test" bind:open={testing}>
	<form
		class="form"
		method="post"
		action="?/test"
		{@attach enhance(() => {
			sending = true;
			return async ({ result, update }) => {
				await update({ reset: false, navigate: false });
				sending = false;
				if (result.type !== 'success') return;
				testing = false;
				const tested = form?.tested;
				if (tested) toast(tested.result, { tone: tested.arrived ? 'success' : 'error' });
			};
		})}
	>
		<p>Sends made-up data to <strong class="wrap-anywhere">{webhook.url}</strong>.</p>
		<div class="field">
			Event
			<Select name="event" label="Event" options={eventOptions} bind:value={sample} />
		</div>
		<p class="error" role="alert">{message ?? ''}</p>
		<button class="button" disabled={sending}>{sending ? 'Sending…' : 'Send'}</button>
	</form>
</Drawer>

<ConfirmDialog
	title="Replace secret"
	confirm="Replace"
	action="?/secret"
	done="Secret replaced"
	bind:open={replacing}
>
	bub signs everything with the new secret right away, so receivers that check it refuse requests
	until they have it too.
</ConfirmDialog>

<ConfirmDialog
	title="Delete webhook"
	confirm="Delete"
	action="?/delete"
	done="Webhook deleted"
	bind:open={deleting}
>
	bub stops sending events to <strong>{webhook.name}</strong> and forgets what it sent. This can't be
	undone.
</ConfirmDialog>
