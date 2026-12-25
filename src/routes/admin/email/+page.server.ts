import { randomInt } from 'node:crypto';
import { fail, redirect } from '@sveltejs/kit';
import { requireInstanceAdmin } from '#lib/server/access.ts';
import {
	activateEmail,
	getEmailConfig,
	getPendingEmail,
	isEmailOn,
	setPendingEmail,
	turnEmailOff
} from '#lib/server/email/config.ts';
import { deliver } from '#lib/server/email/deliver.ts';
import { readEmailForm, withoutSecrets } from '#lib/server/email/form.ts';
import { testMessage } from '#lib/server/email/messages.ts';
import { text } from '#lib/server/form.ts';
import type { Actions, PageServerLoad } from './$types';

/** Pending settings belong to the administrator who received the code. */
async function getOwnPending(userId: string) {
	const pending = await getPendingEmail();
	return pending?.userId === userId ? pending : null;
}

export const load: PageServerLoad = async ({ locals }) => {
	const current = requireInstanceAdmin(locals);
	const active = await getEmailConfig();
	const pending = await getOwnPending(current.id);
	const shown = pending?.config ?? active;

	return {
		isOn: isEmailOn(),
		activeProvider: active?.provider ?? null,
		sentTo: pending?.sentTo ?? null,
		saved: shown && withoutSecrets(shown),
		ownEmail: current.email
	};
};

export const actions: Actions = {
	test: async ({ locals, request }) => {
		const current = requireInstanceAdmin(locals);
		const pending = await getOwnPending(current.id);
		const read = readEmailForm(
			await request.formData(),
			pending?.config ?? (await getEmailConfig())
		);
		if ('message' in read) return fail(400, { message: read.message });

		const code = String(randomInt(1_000_000)).padStart(6, '0');
		try {
			await deliver(read.config, testMessage(current.email, code));
		} catch (cause) {
			const reason = cause instanceof Error ? cause.message : String(cause);
			return fail(400, { message: `The message couldn't be sent. ${reason}` });
		}
		await setPendingEmail({
			config: read.config,
			code,
			userId: current.id,
			sentTo: current.email
		});
	},
	confirm: async ({ locals, request }) => {
		const current = requireInstanceAdmin(locals);
		const code = text(await request.formData(), 'code').replace(/\s/g, '');
		const pending = await getOwnPending(current.id);
		if (!pending || pending.code !== code) {
			return fail(400, { codeMessage: "That isn't the code from the latest message." });
		}
		await activateEmail(pending);
		redirect(303, '/admin');
	},
	cancel: async ({ locals }) => {
		requireInstanceAdmin(locals);
		await setPendingEmail(null);
	},
	off: ({ locals }) => {
		requireInstanceAdmin(locals);
		turnEmailOff();
		redirect(303, '/admin');
	}
};
