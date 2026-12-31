import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { requireUser } from '#lib/server/access.ts';
import { deleteAccount, deletionBlockers } from '#lib/server/account-deletion.ts';
import {
	hasTwoFactor,
	messageFor,
	passkeyOptions,
	postAuth,
	requestAuth
} from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import { changeEmail } from '#lib/server/email-change.ts';
import { text } from '#lib/server/form.ts';
import { listOwnGrants, revokeGrant } from '#lib/server/oauth/grants.ts';
import { chosenPicture, removePicture, savePicture } from '#lib/server/pictures.ts';
import {
	authenticatorSetup,
	listPasskeys,
	recoveryCodes,
	removePasskey
} from '#lib/server/two-factor.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const { id, name, email } = requireUser(locals);
	const twoFactor = hasTwoFactor(id);
	return {
		name,
		email,
		picture: chosenPicture({ userId: id }),
		twoFactor,
		recoveryCodesLeft: twoFactor ? (await recoveryCodes(id)).length : 0,
		passkeys: listPasskeys(id),
		apps: listOwnGrants(id),
		blockers: deletionBlockers(id)
	};
};

export const actions: Actions = {
	name: async (event) => {
		const { id } = requireUser(event.locals);
		const name = text(await event.request.formData(), 'name').trim();
		if (!name) return fail(400, { nameMessage: 'Enter your name.' });
		db.update(user).set({ name }).where(eq(user.id, id)).run();
	},
	picture: async (event) => {
		const { id } = requireUser(event.locals);
		return savePicture({ userId: id }, await event.request.formData());
	},
	removePicture: (event) => {
		const { id } = requireUser(event.locals);
		removePicture({ userId: id });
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
	setUpTwoFactor: async (event) => {
		requireUser(event.locals);
		const password = text(await event.request.formData(), 'password');
		const { problem, data } = await requestAuth<{ totpURI: string }>(event, '/two-factor/enable', {
			password
		});
		if (problem) return fail(problem.status, { message: problem.message });
		return { authenticator: authenticatorSetup(data.totpURI) };
	},
	confirmTwoFactor: async (event) => {
		const { id } = requireUser(event.locals);
		// Once it's on, seeing the recovery codes takes the password.
		if (hasTwoFactor(id)) return fail(400, { message: messageFor('TOTP_ALREADY_ENABLED') });

		const code = text(await event.request.formData(), 'code').replace(/\s/g, '');
		const problem = await postAuth(event, '/two-factor/verify-totp', { code });
		if (problem) return fail(problem.status, { message: problem.message });
		return { recoveryCodes: await recoveryCodes(id) };
	},
	replaceRecoveryCodes: async (event) => {
		requireUser(event.locals);
		const password = text(await event.request.formData(), 'password');
		const { problem, data } = await requestAuth<{ backupCodes: string[] }>(
			event,
			'/two-factor/generate-backup-codes',
			{ password }
		);
		if (problem) return fail(problem.status, { message: problem.message });
		return { recoveryCodes: data.backupCodes };
	},
	turnOffTwoFactor: async (event) => {
		requireUser(event.locals);
		const password = text(await event.request.formData(), 'password');
		const problem = await postAuth(event, '/two-factor/disable', { password });
		if (problem) return fail(problem.status, { twoFactorMessage: problem.message });
	},
	addPasskey: async (event) => {
		requireUser(event.locals);
		const password = text(await event.request.formData(), 'password');
		const problem = await postAuth(event, '/verify-password', { password });
		if (problem) return fail(problem.status, { message: problem.message });
		return { passkeyOptions: await passkeyOptions(event) };
	},
	removePasskey: async (event) => {
		const { id } = requireUser(event.locals);
		removePasskey(id, text(await event.request.formData(), 'passkey'));
	},
	disconnectApp: async (event) => {
		const { id } = requireUser(event.locals);
		revokeGrant(text(await event.request.formData(), 'id'), { userId: id });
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
