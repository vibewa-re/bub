import { error, redirect } from '@sveltejs/kit';
import { requireUser } from '#lib/server/access.ts';
import { auth } from '#lib/server/auth.ts';
import { findInvitation } from '#lib/server/invitations.ts';
import { refusalAsFailure } from '#lib/server/refusal.ts';
import type { Actions, PageServerLoad } from './$types';

function requireInvitation(id: string) {
	const invitation = findInvitation(id);
	if (!invitation) error(404, 'This invitation was already used, cancelled or has expired.');
	return invitation;
}

export const load: PageServerLoad = ({ locals, params }) => {
	const { id, email, role, organization } = requireInvitation(params.id);
	return {
		invitation: { id, email, role, organization },
		userEmail: locals.user?.email ?? null
	};
};

export const actions: Actions = {
	default: async ({ locals, params, request }) => {
		requireUser(locals);
		const invitation = requireInvitation(params.id);
		const refused = await refusalAsFailure(
			auth.api.acceptInvitation({
				headers: request.headers,
				body: { invitationId: invitation.id }
			})
		);
		if (refused) return refused;
		redirect(303, `/o/${invitation.slug}`);
	}
};
