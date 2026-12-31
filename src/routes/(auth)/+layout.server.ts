import { redirect } from '@sveltejs/kit';
import { continuation, homePath } from '#lib/server/access.ts';
import { isEmailOn } from '#lib/server/email/config.ts';
import { findInvitation } from '#lib/server/invitations.ts';
import { getSettings } from '#lib/server/settings.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, url }) => {
	const invite = findInvitation(url.searchParams.get('invite'));
	if (locals.user) {
		redirect(
			303,
			invite ? `/invite/${invite.id}` : (continuation(url) ?? homePath(locals.user.email))
		);
	}

	return {
		invite: invite && { id: invite.id, email: invite.email },
		emailOn: isEmailOn(),
		canSignUp: invite !== null || getSettings().signupMode !== 'invite'
	};
};
