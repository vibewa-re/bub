<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import CopyField from '#lib/components/CopyField.svelte';
	import FormDialog from '#lib/components/FormDialog.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Select from '#lib/components/Select.svelte';
	import Pagination from '#lib/components/Pagination.svelte';
	import { saving } from '#lib/saving.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const roles = ['viewer', 'editor', 'admin'].map((role) => ({ value: role, label: role }));

	let invitedRole = $state('viewer');
	const roleForms: Record<string, HTMLFormElement> = {};

	// Waits for the choice to reach the form's hidden field.
	async function changeRole(member: string) {
		await tick();
		roleForms[member].requestSubmit();
	}

	let inviting = $state(false);
	// Emptied when the dialog opens or closes, so an error only shows up where it belongs.
	let message = $derived(form?.message);
</script>

<svelte:head>
	<title>Members · bub</title>
</svelte:head>

<div class="title">
	<h1>Members</h1>
	{#if data.org.canAdmin}
		<FormDialog
			title="Invite someone"
			bind:open={inviting}
			onOpenChange={() => (message = undefined)}
		>
			<form
				class="form"
				method="post"
				action="?/invite"
				{@attach enhance(() => async ({ result, update }) => {
					await update({ navigate: false });
					if (result.type !== 'success') return;
					inviting = false;
					const { notice } = (result.data ?? {}) as { notice?: string };
					toast(notice ?? 'Invitation created.');
				})}
			>
				<label class="field">
					Email
					<input type="email" name="email" autocomplete="off" required />
				</label>
				<label class="field">
					Role
					<Select name="role" options={roles} bind:value={invitedRole} />
				</label>
				<p class="error" role="alert">{message ?? ''}</p>
				<button class="button">
					{data.emailOn ? 'Send invitation' : 'Create invitation link'}
				</button>
			</form>
		</FormDialog>
	{/if}
</div>

<p class="error not-empty:mb-6" role="alert">{inviting ? '' : (message ?? '')}</p>

<ul class="rows">
	{#each data.members as member (member.id)}
		<li>
			<div class="grid min-w-0 wrap-anywhere">
				<strong class="font-semibold">{member.name}</strong>
				<span class="text-faded">{member.email}</span>
			</div>
			{#if data.org.canAdmin && !member.isSelf}
				<div class="flex items-center gap-4">
					<form
						method="post"
						action="?/role"
						bind:this={roleForms[member.id]}
						{@attach saving('Role changed')}
					>
						<input type="hidden" name="member" value={member.id} />
						<Select
							name="role"
							label="Role of {member.name}"
							options={roles}
							value={member.role}
							onValueChange={() => changeRole(member.id)}
						/>
					</form>
					<ConfirmDialog
						title="Remove member"
						confirm="Remove"
						action="?/remove"
						done="Member removed"
						fields={{ member: member.id }}
					>
						{#snippet trigger(props)}
							<button {...props} class="text-button" aria-label="Remove {member.name}">
								Remove
							</button>
						{/snippet}
						<strong>{member.name}</strong> will lose access to {data.org.name}.
					</ConfirmDialog>
				</div>
			{:else}
				<span>{member.role}</span>
			{/if}
		</li>
	{/each}
</ul>
<Pagination {...data.paging} noun="member" />

{#if data.invitations.length > 0}
	<section class="mt-12 grid gap-4">
		<h2>Pending invitations</h2>
		<p>Each link works for 7 days, and only for its recipient.</p>
		<ul class="rows">
			{#each data.invitations as invitation (invitation.id)}
				<li>
					<div class="grid min-w-0 wrap-anywhere">
						<strong class="font-semibold">{invitation.email}</strong>
						<span class="text-faded">{invitation.role}</span>
					</div>
					<form method="post" action="?/cancel" {@attach saving('Invitation cancelled')}>
						<input type="hidden" name="invitation" value={invitation.id} />
						<button class="text-button" aria-label="Cancel invitation for {invitation.email}">
							Cancel
						</button>
					</form>
					<CopyField
						value="{page.url.origin}/invite/{invitation.id}"
						label="Invitation link for {invitation.email}"
					/>
				</li>
			{/each}
		</ul>
	</section>
{/if}
