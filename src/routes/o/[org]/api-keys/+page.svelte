<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Trash from '@lucide/svelte/icons/trash';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import ActionMenu from '#lib/components/ActionMenu.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import CopyField from '#lib/components/CopyField.svelte';
	import Drawer from '#lib/components/Drawer.svelte';
	import FormDialog from '#lib/components/FormDialog.svelte';
	import Select from '#lib/components/Select.svelte';
	import RadioGroup from '#lib/components/RadioGroup.svelte';
	import ShareXForm from '#lib/components/ShareXForm.svelte';
	import {
		allows,
		API_BASE,
		describeScopes,
		levelLabels,
		MAX_KEY_NAME_LENGTH,
		scopeAreas,
		type Scope
	} from '#lib/api/keys.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
	const permissionOptions = [
		{ value: 'full' as const, label: 'Everything' },
		{ value: 'restricted' as const, label: 'Only what I choose' }
	];

	type Level = keyof typeof levelLabels;
	let permissions = $state<'full' | 'restricted'>('full');
	/** How far the new key goes in each area, while it is limited. */
	let levels = $state(
		Object.fromEntries(scopeAreas.map(({ area }) => [area, 'none'])) as Record<string, Level>
	);
	let creating = $state(false);
	// Emptied when the dialog opens or closes, so an error only shows up where it belongs.
	let message = $derived(form?.message);

	let revoked = $state({ id: '', name: '' });
	let revoking = $state(false);

	/** The key to make a config for ShareX with. Without the key itself, the dialog asks for it. */
	let configured = $state<{ key: string | null; prefix: string }>({ key: null, prefix: '' });
	let configuring = $state(false);

	/** Whether ShareX could create links with a key. */
	const canShorten = (scopes: Scope[] | null) =>
		data.domains.length > 0 && allows(scopes, 'links:write');

	function configure(key: string | null, prefix: string) {
		configured = { key, prefix };
		configuring = true;
	}
</script>

<svelte:head>
	<title>API keys · bub</title>
</svelte:head>

<div class="title">
	<h1>API keys</h1>
	<FormDialog
		title="New API key"
		short="New"
		bind:open={creating}
		onOpenChange={() => (message = undefined)}
	>
		<form
			class="form"
			method="post"
			action="?/create"
			{@attach enhance(() => async ({ result, update }) => {
				await update({ navigate: false });
				if (result.type === 'success') creating = false;
			})}
		>
			<label class="field">
				Name
				<input
					name="name"
					placeholder="Website"
					maxlength={MAX_KEY_NAME_LENGTH}
					autocomplete="off"
					required
				/>
			</label>
			<RadioGroup
				legend="What it can do"
				name="permissions"
				options={permissionOptions}
				bind:value={permissions}
			/>
			{#if permissions === 'restricted'}
				<div class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2">
					{#each scopeAreas as { area, label, levels: offered } (area)}
						<span class="font-medium">{label}</span>
						<Select
							name="scope-{area}"
							{label}
							options={(['none', ...offered] as Level[]).map((value) => ({
								value,
								label: levelLabels[value]
							}))}
							bind:value={levels[area]}
						/>
					{/each}
				</div>
			{/if}
			<p class="error" role="alert">{message ?? ''}</p>
			<button class="button">Create API key</button>
		</form>
	</FormDialog>
</div>

<p class="mb-6 max-w-2xl">
	Programs use the API of {data.org.name} with a key. A key can do everything the API offers, or only
	what you choose for it. The API is at
	<code>{page.url.origin}{API_BASE}</code>, and
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- no page, but a file -->
	<a href={data.description}>its OpenAPI description</a> says what it takes.
</p>

<!-- On the page and not in a dialog, so that it is also there without JavaScript. -->
{#if form?.key}
	<div class="mb-6 grid max-w-2xl gap-3 rounded-xl border border-line bg-field p-4">
		<div class="grid gap-3" role="status">
			<p><strong>Copy your new key now.</strong> bub won't show it again.</p>
			<CopyField value={form.key} label="API key" />
		</div>
		{#if canShorten(form.scopes)}
			<button class="button quiet" onclick={() => configure(form.key, form.key)}>
				<Download />Use it with ShareX
			</button>
		{/if}
	</div>
{/if}

{#if data.keys.length > 0}
	<ul class="rows">
		{#each data.keys as key (key.id)}
			<li class="flex-nowrap!">
				<span
					class="-mr-1 grid size-9 flex-none place-items-center rounded-lg border border-line bg-black text-faded"
				>
					<KeyRound class="size-5" />
				</span>
				<div class="grid min-w-0 flex-1 leading-snug wrap-anywhere">
					<span>
						<strong class="font-semibold">{key.name}</strong>
						<code class="text-sm text-faded">{key.prefix}…</code>
					</span>
					<span class="text-sm">{describeScopes(key.scopes)}</span>
					<span class="text-sm text-faded">
						Created {key.creator ? `by ${key.creator} ` : ''}on {day.format(key.createdAt)} ·
						{key.lastUsedAt ? `last used on ${day.format(key.lastUsedAt)}` : 'never used'}
					</span>
				</div>
				<ActionMenu
					label="Actions for {key.name}"
					title={key.name}
					actions={[
						...(canShorten(key.scopes)
							? [
									{
										icon: Download,
										label: 'Export ShareX config',
										run: () => configure(null, key.prefix)
									}
								]
							: []),
						{
							icon: Trash,
							label: 'Revoke',
							danger: true,
							run: () => {
								revoked = key;
								revoking = true;
							}
						}
					]}
				/>
			</li>
		{/each}
	</ul>
{:else}
	<p class="rounded-xl border border-line bg-field px-4 py-8 text-center">No API keys yet.</p>
{/if}

<ConfirmDialog
	title="Revoke API key"
	confirm="Revoke"
	action="?/revoke"
	done="API key revoked"
	fields={{ id: revoked.id }}
	bind:open={revoking}
>
	Programs that use <strong>{revoked.name}</strong> stop working immediately. This can't be undone.
</ConfirmDialog>

<Drawer title="Use it with ShareX" bind:open={configuring}>
	<ShareXForm
		{...configured}
		domains={data.domains}
		folders={data.folders}
		tags={data.tags}
		ondone={() => (configuring = false)}
	/>
</Drawer>
