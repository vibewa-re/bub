<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import CopyField from '#lib/components/CopyField.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const roles = ['viewer', 'editor', 'admin'];
</script>

<svelte:head>
	<title>Members · bub</title>
</svelte:head>

<div class="title"><h1>Members</h1></div>

<p class="error" role="alert">{form?.message ?? ''}</p>

<ul class="rows">
	{#each data.members as member (member.id)}
		<li>
			<div class="person">
				<strong>{member.name}</strong>
				<span>{member.email}</span>
			</div>
			{#if data.org.canAdmin && !member.isSelf}
				<div class="controls">
					<form
						method="post"
						action="?/role"
						{@attach enhance(() => {
							return ({ update }) => update({ reset: false });
						})}
					>
						<input type="hidden" name="member" value={member.id} />
						<select
							class="input"
							name="role"
							aria-label="Role of {member.name}"
							value={member.role}
							onchange={(event) => event.currentTarget.form?.requestSubmit()}
						>
							{#each roles as role (role)}<option>{role}</option>{/each}
						</select>
					</form>
					<form
						method="post"
						action="?/remove"
						{@attach enhance(({ cancel }) => {
							if (!confirm(`Remove ${member.name} from ${data.org.name}?`)) cancel();
						})}
					>
						<input type="hidden" name="member" value={member.id} />
						<button class="text-button" aria-label="Remove {member.name}">Remove</button>
					</form>
				</div>
			{:else}
				<span>{member.role}</span>
			{/if}
		</li>
	{/each}
</ul>

{#if data.org.canAdmin}
	<section class="narrow">
		<h2>Invite someone</h2>
		<form class="form" method="post" action="?/invite" {@attach enhance()}>
			<label class="field">
				Email
				<input type="email" name="email" autocomplete="off" required />
			</label>
			<label class="field">
				Role
				<select name="role">
					{#each roles as role (role)}<option>{role}</option>{/each}
				</select>
			</label>
			<button class="button">{data.emailOn ? 'Send invitation' : 'Create invitation link'}</button>
			<p role="status">{form?.notice ?? ''}</p>
		</form>
	</section>

	{#if data.invitations.length > 0}
		<section>
			<h2>Pending invitations</h2>
			<p>Each link works for 7 days, and only for its recipient.</p>
			<ul class="rows">
				{#each data.invitations as invitation (invitation.id)}
					<li>
						<div class="person">
							<strong>{invitation.email}</strong>
							<span>{invitation.role}</span>
						</div>
						<form method="post" action="?/cancel" {@attach enhance()}>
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
{/if}

<style>
	section {
		display: grid;
		gap: 1rem;
		margin-top: 3rem;
	}

	.person {
		display: grid;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.person strong {
		font-weight: 600;
	}

	.person span {
		color: var(--faded);
	}

	.controls {
		display: flex;
		gap: 1rem;
		align-items: center;
	}
</style>
