import { error, fail, redirect } from '@sveltejs/kit';
import { requireMember } from '#lib/server/access.ts';
import { text } from '#lib/server/form.ts';
import { paginate } from '#lib/server/paging.ts';
import {
	countDeliveries,
	deleteWebhook,
	findWebhook,
	listDeliveries,
	readWebhook,
	replaceSecret,
	setWebhookOn,
	testWebhook,
	updateWebhook
} from '#lib/server/webhooks.ts';
import { isWebhookEvent } from '#lib/webhooks.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

function requireWebhook(event: Pick<RequestEvent, 'locals' | 'params'>) {
	const org = requireMember(event, 'admin');
	const webhook = findWebhook(org.id, event.params.webhook);
	if (!webhook) error(404, 'Not found');
	return { org, webhook };
}

export const load: PageServerLoad = async (event) => {
	const { webhook } = requireWebhook(event);
	const paging = paginate(event.url, await countDeliveries(webhook.id));
	return { webhook, paging, deliveries: listDeliveries(webhook.id, paging) };
};

export const actions: Actions = {
	save: async (event) => {
		const { webhook } = requireWebhook(event);
		const input = readWebhook(await event.request.formData());
		if ('message' in input) return fail(400, { message: input.message });
		updateWebhook(webhook.id, input);
	},
	test: async (event) => {
		const { webhook } = requireWebhook(event);
		const chosen = text(await event.request.formData(), 'event');
		if (!isWebhookEvent(chosen)) return fail(400, { message: 'Choose an event.' });
		return { tested: await testWebhook(webhook.id, chosen) };
	},
	secret: async (event) => {
		const { webhook } = requireWebhook(event);
		/** The only time the secret leaves the server. */
		return { secret: await replaceSecret(webhook.id) };
	},
	on: (event) => setWebhookOn(requireWebhook(event).webhook.id, true),
	off: (event) => setWebhookOn(requireWebhook(event).webhook.id, false),
	delete: (event) => {
		const { org, webhook } = requireWebhook(event);
		deleteWebhook(webhook.id);
		redirect(303, `/o/${org.slug}/settings/webhooks`);
	}
};
