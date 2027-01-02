import { randomBytes } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { sampleData } from '#lib/api/webhooks.ts';
import { db } from '#lib/server/db/index.ts';
import { user, webhook, webhookDelivery } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';
import { isUsualAddress } from '#lib/server/public-request.ts';
import { seal } from '#lib/server/sealed.ts';
import { compose } from '#lib/server/webhooks/announce.ts';
import { attempt, disableWebhook, hasArrived, SECRET_START } from '#lib/server/webhooks/deliver.ts';
import { completeUrl } from '#lib/web-url.ts';
import {
	MAX_WEBHOOK_NAME_LENGTH,
	MAX_WEBHOOKS,
	webhookEvents,
	type DeliveryState,
	type WebhookEvent
} from '#lib/webhooks.ts';

const MAX_URL_LENGTH = 2048;

const shown = {
	id: webhook.id,
	name: webhook.name,
	url: webhook.url,
	events: webhook.events,
	failures: webhook.failures,
	disabledAt: webhook.disabledAt,
	/** Null once the account is deleted. */
	creator: user.name,
	createdAt: webhook.createdAt
};

const own = (organizationId: string, id: string) =>
	and(eq(webhook.id, id), eq(webhook.organizationId, organizationId));

export const listWebhooks = (organizationId: string) =>
	db
		.select(shown)
		.from(webhook)
		.leftJoin(user, eq(user.id, webhook.createdBy))
		.where(eq(webhook.organizationId, organizationId))
		.orderBy(desc(webhook.createdAt), desc(webhook.id))
		.all();

export const findWebhook = (organizationId: string, id: string) =>
	db
		.select(shown)
		.from(webhook)
		.leftJoin(user, eq(user.id, webhook.createdBy))
		.where(own(organizationId, id))
		.get();

/** What the form says about a webhook, or why that can't be saved. */
export function readWebhook(
	data: FormData
): { name: string; url: string; events: WebhookEvent[] } | { message: string } {
	const name = text(data, 'name').trim();
	if (!name) return { message: 'Enter a name.' };
	if (name.length > MAX_WEBHOOK_NAME_LENGTH) {
		return { message: `Use at most ${MAX_WEBHOOK_NAME_LENGTH} characters for the name.` };
	}
	const url = URL.parse(completeUrl(text(data, 'url')));
	if (!url || !isUsualAddress(url)) {
		return { message: 'Enter a URL that starts with https:// and has no port.' };
	}
	if (url.href.length > MAX_URL_LENGTH) return { message: 'This URL is too long.' };
	const events = webhookEvents.filter((event) => data.has(`event-${event}`));
	if (events.length === 0) return { message: 'Choose at least one event.' };
	return { name, url: url.href, events };
}

const newSecret = () => SECRET_START + randomBytes(24).toString('base64');

/** Creates a webhook and returns its secret, or why it can't be created. */
export async function createWebhook(
	organizationId: string,
	userId: string,
	input: { name: string; url: string; events: WebhookEvent[] }
): Promise<{ secret: string } | { message: string }> {
	const secret = newSecret();
	const sealed = await seal({ secret });
	return db.transaction((tx) => {
		const existing = tx
			.select({ id: webhook.id })
			.from(webhook)
			.where(eq(webhook.organizationId, organizationId))
			.all();
		if (existing.length >= MAX_WEBHOOKS) {
			return { message: `An organization can have at most ${MAX_WEBHOOKS} webhooks.` };
		}
		tx.insert(webhook)
			.values({ ...input, organizationId, secret: sealed, createdBy: userId })
			.run();
		return { secret };
	});
}

export function updateWebhook(
	id: string,
	input: { name: string; url: string; events: WebhookEvent[] }
) {
	db.update(webhook).set(input).where(eq(webhook.id, id)).run();
}

/** Replaces the secret right away and returns the new one. */
export async function replaceSecret(id: string): Promise<string> {
	const secret = newSecret();
	db.update(webhook)
		.set({ secret: await seal({ secret }) })
		.where(eq(webhook.id, id))
		.run();
	return secret;
}

export function setWebhookOn(id: string, on: boolean) {
	if (!on) return disableWebhook(id);
	db.update(webhook).set({ disabledAt: null, failures: 0 }).where(eq(webhook.id, id)).run();
}

export function deleteWebhook(id: string) {
	db.delete(webhook).where(eq(webhook.id, id)).run();
}

/** Sends made-up data once, also while the webhook is off, and returns how that went. */
export async function testWebhook(id: string, event: WebhookEvent) {
	const delivery = db
		.insert(webhookDelivery)
		.values({ ...compose(event, sampleData(event), true), webhookId: id })
		.returning({ id: webhookDelivery.id })
		.get();
	const outcome = await attempt(delivery.id);
	if (!outcome) return { arrived: false, result: 'The test was interrupted.' };
	return {
		arrived: hasArrived(outcome),
		result: outcome.error ?? `The receiver answered with ${outcome.status}`
	};
}

function stateOf(
	row: Pick<typeof webhookDelivery.$inferSelect, 'deliveredAt' | 'nextAttemptAt' | 'attempts'>
): DeliveryState {
	if (row.deliveredAt) return 'delivered';
	if (row.nextAttemptAt) return row.attempts === 0 ? 'waiting' : 'retrying';
	return row.attempts === 0 ? 'canceled' : 'failed';
}

export const countDeliveries = (webhookId: string) =>
	db.$count(webhookDelivery, eq(webhookDelivery.webhookId, webhookId));

export const listDeliveries = (webhookId: string, page: { limit: number; offset: number }) =>
	db
		.select()
		.from(webhookDelivery)
		.where(eq(webhookDelivery.webhookId, webhookId))
		.orderBy(desc(webhookDelivery.createdAt), desc(webhookDelivery.id))
		.limit(page.limit)
		.offset(page.offset)
		.all()
		.map((row) => ({
			id: row.id,
			event: row.event,
			body: row.body,
			test: row.test,
			attempts: row.attempts,
			nextAttemptAt: row.nextAttemptAt,
			status: row.status,
			response: row.response,
			error: row.error,
			createdAt: row.createdAt,
			state: stateOf(row)
		}));
