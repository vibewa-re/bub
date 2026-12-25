import { fail } from '@sveltejs/kit';
import { requireUser } from '#lib/server/access.ts';
import { postAuth } from '#lib/server/auth.ts';
import { text } from '#lib/server/form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => ({ email: requireUser(locals).email });

export const actions: Actions = {
	default: async (event) => {
		requireUser(event.locals);
		const data = await event.request.formData();
		const problem = await postAuth(event, '/change-password', {
			currentPassword: text(data, 'current'),
			newPassword: text(data, 'new'),
			revokeOtherSessions: true
		});
		if (problem) return fail(problem.status, { message: problem.message });
		return { changed: true };
	}
};
