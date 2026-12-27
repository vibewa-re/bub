<script lang="ts">
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import CalendarX from '@lucide/svelte/icons/calendar-x';
	import Gauge from '@lucide/svelte/icons/gauge';
	import Lock from '@lucide/svelte/icons/lock';
	import X from '@lucide/svelte/icons/x';
	import { untrack } from 'svelte';
	import Checkbox from '#lib/components/Checkbox.svelte';
	import MomentPicker from '#lib/components/MomentPicker.svelte';
	import OptionDialog from '#lib/components/OptionDialog.svelte';
	import type { LinkOptions } from '#lib/link-options.ts';
	import { momentFrom, typedFrom } from '#lib/moments.ts';
	import { completeUrl } from '#lib/web-url.ts';

	let { initial }: { initial: Partial<LinkOptions> } = $props();

	/** What gets saved along with the link. Null means that an option is off. */
	let options = $state(
		untrack(() => ({
			/** Empty keeps the password that the link already has. */
			password: initial.hasPassword ? '' : null,
			maxUses: initial.maxUses ?? null,
			startsAt: initial.startsAt ?? null,
			expiresAt: initial.expiresAt ?? null,
			expiredUrl: initial.expiredUrl ?? ''
		}))
	);

	let indexable = $state(untrack(() => initial.indexable ?? false));

	// What is typed into the dialogs, which only counts once they are saved.
	let password = $state('');
	let maxUses = $state<number | null>(100);
	let start = $state(typedFrom(null, '00:00'));
	let expiration = $state(typedFrom(null, '23:59'));
	let expiredUrl = $state('');
	let startsAt = $derived(momentFrom(start));
	let expiresAt = $derived(momentFrom(expiration));

	let field = $state<HTMLInputElement>();
	let keepsPassword = $derived(options.password === '');
</script>

{#snippet afterwards()}
	<label class="field">
		Expiration URL
		<input
			type="url"
			bind:value={expiredUrl}
			placeholder="https://example.com/over"
			onchange={() => (expiredUrl = completeUrl(expiredUrl))}
		/>
		<small class="text-faded">
			Optional. Where visitors go once the link has expired or is used up.
		</small>
	</label>
{/snippet}

<fieldset class="min-w-0">
	<legend class="pb-1.5 font-medium">Options</legend>
	<div class="flex flex-wrap gap-1.5">
		<OptionDialog
			icon={Lock}
			label="Password"
			on={options.password !== null}
			onopen={() => (password = options.password ?? '')}
			save={() => (options.password = password)}
			clear={() => (options.password = null)}
		>
			<label class="field">
				Password
				<!-- Shown while typing, because it can't be looked up later. -->
				<span class="relative">
					<input
						class="pr-12!"
						bind:this={field}
						bind:value={password}
						placeholder={keepsPassword ? 'Unchanged' : undefined}
						required={!keepsPassword}
						maxlength="128"
						autocapitalize="none"
						autocomplete="off"
						spellcheck="false"
					/>
					{#if password}
						<button
							class="icon absolute top-1/2 right-1.5 -translate-y-1/2 text-faded hover:text-ink"
							type="button"
							aria-label="Clear what was typed"
							onclick={() => {
								password = '';
								field?.focus();
							}}
						>
							<X class="size-5" />
						</button>
					{/if}
				</span>
				<small class="text-faded">
					{keepsPassword
						? 'The link has a password. Type a new one to replace it.'
						: 'Visitors have to enter it before the link opens.'}
				</small>
			</label>
		</OptionDialog>

		<OptionDialog
			icon={Gauge}
			label="Use limit"
			on={options.maxUses !== null}
			onopen={() => {
				maxUses = options.maxUses ?? 100;
				expiredUrl = options.expiredUrl;
			}}
			save={() => {
				options.maxUses = maxUses;
				options.expiredUrl = expiredUrl;
			}}
			clear={() => (options.maxUses = null)}
		>
			<label class="field">
				Stops working after
				<span class="flex items-center gap-2.5 font-normal">
					<input
						class="max-w-32"
						type="number"
						bind:value={maxUses}
						min="1"
						step="1"
						inputmode="numeric"
						required
					/>
					{maxUses === 1 ? 'use' : 'uses'}
					{#if typeof initial.maxUses === 'number'}
						<small class="text-faded">{initial.uses} so far</small>
					{/if}
				</span>
			</label>
			{@render afterwards()}
		</OptionDialog>

		<OptionDialog
			icon={CalendarClock}
			label="Start date"
			on={options.startsAt !== null}
			onopen={() => (start = typedFrom(options.startsAt, '00:00'))}
			check={() => (startsAt ? '' : 'Choose a day.')}
			save={() => (options.startsAt = startsAt)}
			clear={() => (options.startsAt = null)}
		>
			<MomentPicker label="Start date" bind:typed={start} />
		</OptionDialog>

		<OptionDialog
			icon={CalendarX}
			label="Expiration"
			on={options.expiresAt !== null}
			onopen={() => {
				expiration = typedFrom(options.expiresAt, '23:59');
				expiredUrl = options.expiredUrl;
			}}
			check={() => {
				if (!expiresAt) return 'Choose a day.';
				return options.startsAt && expiresAt <= options.startsAt
					? 'The link has to expire after it starts.'
					: '';
			}}
			save={() => {
				options.expiresAt = expiresAt;
				options.expiredUrl = expiredUrl;
			}}
			clear={() => (options.expiresAt = null)}
		>
			<MomentPicker label="Expiration" bind:typed={expiration} />
			{@render afterwards()}
		</OptionDialog>
	</div>

	<!-- An option that is off doesn't send its field. -->
	{#if options.password !== null}
		<input type="hidden" name="password" value={options.password} />
	{/if}
	{#if options.maxUses !== null}
		<input type="hidden" name="maxUses" value={options.maxUses} />
	{/if}
	{#if options.startsAt}
		<input type="hidden" name="startsAt" value={options.startsAt.toISOString()} />
	{/if}
	{#if options.expiresAt}
		<input type="hidden" name="expiresAt" value={options.expiresAt.toISOString()} />
	{/if}
	{#if options.maxUses !== null || options.expiresAt}
		<input type="hidden" name="expiredUrl" value={options.expiredUrl} />
	{/if}
</fieldset>

<Checkbox name="indexable" bind:checked={indexable}>Let search engines index this link</Checkbox>
