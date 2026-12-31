import { fail, redirect } from '@sveltejs/kit';
import { continuation, homePath } from '#lib/server/access.ts';
import { requestAuth } from '#lib/server/auth.ts';
import { text } from '#lib/server/form.ts';
import { findInvitation } from '#lib/server/invitations.ts';
import type { Actions } from './$types';

/** The second step of logging in. A cookie from the first one says who it's for. */
export const actions: Actions = {
	default: async (event) => {
		const { searchParams } = event.url;
		const code = text(await event.request.formData(), 'code').replace(/\s/g, '');

		const { problem, data } = await requestAuth<{ user: { email: string } }>(
			event,
			searchParams.has('recovery') ? '/two-factor/verify-backup-code' : '/two-factor/verify-totp',
			{ code }
		);
		if (problem) return fail(problem.status, { message: problem.message });

		const invite = findInvitation(searchParams.get('invite'));
		redirect(
			303,
			invite ? `/invite/${invite.id}` : (continuation(event.url) ?? homePath(data.user.email))
		);
	}
};
