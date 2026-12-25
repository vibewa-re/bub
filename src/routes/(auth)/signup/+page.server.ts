import { fail, redirect } from '@sveltejs/kit';
import { homePath } from '#lib/server/access.ts';
import { INVITE_HEADER, postAuth } from '#lib/server/auth.ts';
import { text } from '#lib/server/form.ts';
import { isEmailOn } from '#lib/server/email/config.ts';
import { afterVerification, findInvitation } from '#lib/server/invitations.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async (event) => {
		const data = await event.request.formData();
		const name = text(data, 'name').trim();
		const email = text(data, 'email').trim();
		const password = text(data, 'password');

		if (!name) return fail(400, { message: 'Enter your name.', name, email });

		const invite = findInvitation(event.url.searchParams.get('invite'));
		const error = await postAuth(
			event,
			'/sign-up/email',
			{ name, email, password, callbackURL: afterVerification(invite) },
			invite ? { [INVITE_HEADER]: invite.id } : {}
		);
		if (error) return fail(error.status, { message: error.message, name, email });

		// The account can't be used until its address is confirmed.
		if (isEmailOn()) return { sentTo: email };

		redirect(303, invite ? `/invite/${invite.id}` : homePath(email));
	}
};
