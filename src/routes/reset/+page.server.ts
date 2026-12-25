import { fail, redirect } from '@sveltejs/kit';
import { postAuth } from '#lib/server/auth.ts';
import { isEmailOn } from '#lib/server/email/config.ts';
import { text } from '#lib/server/form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ emailOn: isEmailOn() });

export const actions: Actions = {
	default: async (event) => {
		const newPassword = text(await event.request.formData(), 'password');
		const token = event.url.searchParams.get('token') ?? '';

		const problem = await postAuth(event, '/reset-password', { newPassword, token });
		if (problem) return fail(problem.status, { message: problem.message });

		redirect(303, '/login?reset');
	}
};
