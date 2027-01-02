import { fail } from '@sveltejs/kit';
import { requireMember, requireUser } from '#lib/server/access.ts';
import { createWebhook, listWebhooks, readWebhook } from '#lib/server/webhooks.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => {
	const org = requireMember(event, 'admin');
	return { webhooks: listWebhooks(org.id) };
};

export const actions: Actions = {
	create: async (event) => {
		const org = requireMember(event, 'admin');
		const input = readWebhook(await event.request.formData());
		if ('message' in input) return fail(400, { message: input.message });
		const created = await createWebhook(org.id, requireUser(event.locals).id, input);
		if ('message' in created) return fail(400, { message: created.message });
		/** The only time the secret leaves the server. */
		return { secret: created.secret };
	}
};
