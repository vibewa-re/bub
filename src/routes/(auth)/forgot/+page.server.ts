import { error, fail } from '@sveltejs/kit';
import { postAuth } from '#lib/server/auth.ts';
import { isEmailOn } from '#lib/server/email/config.ts';
import { text } from '#lib/server/form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	if (!isEmailOn()) error(404, 'Passwords can only be reset once an administrator sets up email.');
};

export const actions: Actions = {
	default: async (event) => {
		const email = text(await event.request.formData(), 'email').trim();
		const problem = await postAuth(event, '/request-password-reset', { email });
		if (problem) return fail(problem.status, { message: problem.message, email });
		return { sentTo: email };
	}
};
