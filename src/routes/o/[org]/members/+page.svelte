<script lang="ts">
	import Copy from '@lucide/svelte/icons/copy';
	import Eye from '@lucide/svelte/icons/eye';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Shield from '@lucide/svelte/icons/shield';
	import UserMinus from '@lucide/svelte/icons/user-minus';
	import X from '@lucide/svelte/icons/x';
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import ActionMenu from '#lib/components/ActionMenu.svelte';
	import CopyField from '#lib/components/CopyField.svelte';
	import Drawer from '#lib/components/Drawer.svelte';
	import FormDialog from '#lib/components/FormDialog.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Select from '#lib/components/Select.svelte';
	import Pagination from '#lib/components/Pagination.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { saving } from '#lib/saving.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const roles = ['viewer', 'editor', 'admin'].map((role) => ({ value: role, label: role }));

	let invitedRole = $state('viewer');

	const roleIcons = { viewer: Eye, editor: Pencil, admin: Shield };

	// What the menus send. The forms are outside of them, since a menu is gone once it is used.
	let change = $state({ member: '', role: '' });
	let changeForm = $state<HTMLFormElement>();
	let cancelled = $state('');
	let cancelForm = $state<HTMLFormElement>();

	async function changeRole(member: string, role: string) {
		change = { member, role };
		await tick();
		changeForm?.requestSubmit();
	}

	async function cancelInvitation(id: string) {
		cancelled = id;
		await tick();
		cancelForm?.requestSubmit();
	}

	let removed = $state({ id: '', name: '' });
	let removing = $state(false);

	let shownLink = $state('');
	let showingLink = $state(false);

	async function copyInvitation(id: string) {
		const link = `${page.url.origin}/invite/${id}`;
		try {
			// The clipboard API only exists on HTTPS and localhost.
			await navigator.clipboard.writeText(link);
			toast('Invitation link copied');
		} catch {
			shownLink = link;
			showingLink = true;
		}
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
			short="Invite"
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
		<li class="flex-nowrap!">
			<div class="flex min-w-0 flex-1 items-center gap-3">
				<UserAvatar class="size-9" name={member.name} src={member.avatar} />
				<div class="grid min-w-0 leading-snug wrap-anywhere">
					<strong class="font-semibold">{member.name}</strong>
					<span class="text-sm text-faded">{member.email}</span>
				</div>
			</div>
			<span class="text-sm text-faded">{member.role}</span>
			{#if data.org.canAdmin && !member.isSelf}
				<ActionMenu
					label="Actions for {member.name}"
					title={member.name}
					actions={[
						...(['viewer', 'editor', 'admin'] as const)
							.filter((role) => role !== member.role)
							.map((role) => ({
								icon: roleIcons[role],
								label: `Make ${role}`,
								run: () => void changeRole(member.id, role)
							})),
						{
							icon: UserMinus,
							label: 'Remove',
							danger: true,
							run: () => {
								removed = member;
								removing = true;
							}
						}
					]}
				/>
			{/if}
		</li>
	{/each}
</ul>
<Pagination {...data.paging} noun="member" />

{#if data.invitations.length > 0}
	<section class="mt-8 grid gap-4">
		<h2>Pending invitations</h2>
		<p>Each link works for 7 days, and only for its recipient.</p>
		<ul class="rows">
			{#each data.invitations as invitation (invitation.id)}
				<li class="flex-nowrap!">
					<div class="grid min-w-0 leading-snug wrap-anywhere">
						<strong class="font-semibold">{invitation.email}</strong>
						<span class="text-sm text-faded">{invitation.role}</span>
					</div>
					<ActionMenu
						label="Actions for the invitation of {invitation.email}"
						title={invitation.email}
						actions={[
							{ icon: Copy, label: 'Copy link', run: () => void copyInvitation(invitation.id) },
							{
								icon: X,
								label: 'Cancel invitation',
								danger: true,
								run: () => void cancelInvitation(invitation.id)
							}
						]}
					/>
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if data.org.canAdmin}
	<form
		method="post"
		action="?/role"
		hidden
		bind:this={changeForm}
		{@attach saving('Role changed')}
	>
		<input type="hidden" name="member" value={change.member} />
		<input type="hidden" name="role" value={change.role} />
	</form>
	<form
		method="post"
		action="?/cancel"
		hidden
		bind:this={cancelForm}
		{@attach saving('Invitation cancelled')}
	>
		<input type="hidden" name="invitation" value={cancelled} />
	</form>
	<ConfirmDialog
		title="Remove member"
		confirm="Remove"
		action="?/remove"
		done="Member removed"
		fields={{ member: removed.id }}
		bind:open={removing}
	>
		<strong>{removed.name}</strong> will lose access to {data.org.name}.
	</ConfirmDialog>
	<Drawer title="Invitation link" bind:open={showingLink}>
		<CopyField value={shownLink} label="Invitation link" />
	</Drawer>
{/if}
