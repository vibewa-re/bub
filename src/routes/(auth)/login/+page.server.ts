import { fail, redirect } from '@sveltejs/kit';
import { postAuth } from '#lib/server/auth.ts';
import { text } from '#lib/server/form.ts';
import { homePath } from '#lib/server/access.ts';
import { afterVerification, findInvitation } from '#lib/server/invitations.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async (event) => {
		const data = await event.request.formData();
		const email = text(data, 'email').trim();
		const password = text(data, 'password');

		const invite = findInvitation(event.url.searchParams.get('invite'));
		const error = await postAuth(event, '/sign-in/email', {
			email,
			password,
			callbackURL: afterVerification(invite)
		});
		if (error) return fail(error.status, { message: error.message, email });
		redirect(303, invite ? `/invite/${invite.id}` : homePath(email));
	}
};
