<script lang="ts">
	import Dices from '@lucide/svelte/icons/dices';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import { untrack } from 'svelte';
	import { applyAction, enhance } from '$app/forms';
	import LinkOptionsField from '#lib/components/LinkOptionsField.svelte';
	import Select from '#lib/components/Select.svelte';
	import type { LinkOptions } from '#lib/link-options.ts';
	import { needsLogin } from '#lib/saving.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import { completeUrl } from '#lib/web-url.ts';

	type Values = { destination: string; paths: string[]; domain?: string } & Partial<LinkOptions>;

	let {
		action,
		submit,
		domains,
		hostname,
		initial = { destination: '', paths: [] },
		message,
		onsaved
	}: {
		action?: string;
		submit: string;
		/** The domains to choose from, for a new link. */
		domains?: { id: string; hostname: string }[];
		/** The domain of an existing link, which can't change. */
		hostname?: string;
		initial?: Values;
		message?: string;
		/** Runs once the link is saved, with its main address. */
		onsaved: (link: { hostname: string; path: string }) => void | Promise<void>;
	} = $props();

	const id = $props.id();

	// Copied once, so reloading the page's data doesn't undo what someone is typing.
	let destination = $state(untrack(() => initial.destination));
	let paths = $state(untrack(() => (initial.paths.length > 0 ? [...initial.paths] : [''])));
	let domain = $state(untrack(() => initial.domain || domains?.[0]?.id || ''));
	let pending = $state(false);
	let problem = $derived(message);

	/** 32 characters that are hard to mix up. */
	const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
	function randomPath() {
		const bytes = crypto.getRandomValues(new Uint8Array(6));
		paths[0] = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
	}
</script>

<form
	class="form"
	method="post"
	{action}
	{@attach enhance(() => {
		pending = true;
		problem = undefined;
		return async ({ result }) => {
			pending = false;
			if (result.type === 'failure') {
				const { message } = (result.data ?? {}) as { message?: string };
				problem = message ?? 'Something went wrong. Try again.';
			} else if (result.type === 'error') {
				// Stays open, so that nothing typed is lost.
				toast("The link couldn't be saved. Try again.", { tone: 'error' });
			} else if (needsLogin(result)) {
				await applyAction(result);
			} else {
				await onsaved({
					hostname: hostname ?? domains?.find((option) => option.id === domain)?.hostname ?? '',
					path: paths[0].trim().replace(/^\/+|\/+$/g, '')
				});
			}
		};
	})}
>
	<label class="field">
		Destination
		<input
			type="url"
			name="destination"
			placeholder="https://example.com/page"
			bind:value={destination}
			onchange={() => (destination = completeUrl(destination))}
			required
		/>
	</label>

	<div class="grid gap-1">
		<div class="flex items-center justify-between font-medium">
			<label for="{id}-path">Short link</label>
			<button
				class="text-button text-sm text-faded hover:text-ink"
				type="button"
				onclick={randomPath}
			>
				<Dices />Random
			</button>
		</div>
		<!-- The domain always gets the same share, however long it is and whether it can be changed. -->
		<div class="joined">
			{#if domains}
				<Select
					class="part flex items-center justify-between gap-2 text-left"
					name="domain"
					label="Domain"
					bind:value={domain}
					options={domains.map(({ id, hostname }) => ({ value: id, label: hostname }))}
				/>
			{:else}
				<span class="part content-center truncate text-faded" title={hostname}>{hostname}</span>
			{/if}
			<input
				id="{id}-path"
				class="part"
				name="path"
				placeholder="launch"
				bind:value={paths[0]}
				autocapitalize="none"
				autocomplete="off"
				spellcheck="false"
				aria-describedby="{id}-hint"
				required
			/>
		</div>
		<small id="{id}-hint" class="text-faded">Use / for the domain itself</small>
	</div>

	<div class="grid gap-1.5" role="group" aria-labelledby="{id}-aliases">
		<div class="flex items-center justify-between font-medium">
			<span id="{id}-aliases">Aliases</span>
			<button
				class="text-button text-sm text-faded hover:text-ink"
				type="button"
				onclick={() => paths.push('')}
			>
				<Plus />Add alias
			</button>
		</div>
		{#each paths.slice(1), index}
			<div class="flex items-center gap-1.5">
				<input
					class="input"
					name="path"
					aria-label="Alias {index + 1}"
					bind:value={paths[index + 1]}
					autocapitalize="none"
					autocomplete="off"
					spellcheck="false"
				/>
				<button
					class="icon"
					type="button"
					aria-label="Remove alias {index + 1}"
					onclick={() => paths.splice(index + 1, 1)}
				>
					<X class="size-5" />
				</button>
			</div>
		{/each}
	</div>

	<LinkOptionsField {initial} />
	<p class="error" role="alert">{problem ?? ''}</p>
	<button class="button" disabled={pending}>{submit}</button>
</form>
