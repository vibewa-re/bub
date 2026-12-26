import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { requireUser } from '#lib/server/access.ts';
import { deleteAccount, deletionBlockers } from '#lib/server/account-deletion.ts';
import { messageFor, postAuth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import { changeEmail } from '#lib/server/email-change.ts';
import { text } from '#lib/server/form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { id, name, email } = requireUser(locals);
	return { name, email, blockers: deletionBlockers(id) };
};

export const actions: Actions = {
	name: async (event) => {
		const { id } = requireUser(event.locals);
		const name = text(await event.request.formData(), 'name').trim();
		if (!name) return fail(400, { nameMessage: 'Enter your name.' });
		db.update(user).set({ name }).where(eq(user.id, id)).run();
	},
	email: async (event) => {
		const current = requireUser(event.locals);
		const data = await event.request.formData();
		const email = text(data, 'email');

		const problem = await postAuth(event, '/verify-password', { password: text(data, 'password') });
		if (problem) return fail(problem.status, { emailMessage: problem.message, email });

		const result = changeEmail(current, email);
		if ('refusal' in result) return fail(400, { emailMessage: messageFor(result.refusal), email });
		return 'sentTo' in result ? { sentTo: result.sentTo } : { emailChanged: true };
	},
	password: async (event) => {
		requireUser(event.locals);
		const data = await event.request.formData();
		const problem = await postAuth(event, '/change-password', {
			currentPassword: text(data, 'current'),
			newPassword: text(data, 'new'),
			revokeOtherSessions: true
		});
		if (problem) return fail(problem.status, { passwordMessage: problem.message });
		return { passwordChanged: true };
	},
	delete: async (event) => {
		const { id } = requireUser(event.locals);
		const password = text(await event.request.formData(), 'password');
		const problem = await postAuth(event, '/verify-password', { password });
		if (problem) return fail(problem.status, { deleteMessage: problem.message });

		if (!deleteAccount(id)) {
			return fail(400, {
				deleteMessage: "You're the only admin of an organization or of this instance."
			});
		}
		// The session is gone already. This clears its cookie.
		await postAuth(event, '/sign-out');
		redirect(303, '/');
	}
};
