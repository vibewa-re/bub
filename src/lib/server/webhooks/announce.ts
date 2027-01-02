/**
 * Tells webhooks what happened. Everything here has to be called in the transaction that makes the
 * change, so that an event exists exactly if the change does. `deliver.ts` sends them afterwards.
 */
import { ORIGIN } from '$app/env/private';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { WebhookClick, WebhookData } from '#lib/api/webhooks.ts';
import type { Click } from '#lib/server/click-store/file.ts';
import { db } from '#lib/server/db/index.ts';
import { link, webhook, webhookDelivery } from '#lib/server/db/schema.ts';
import { showLinks, shownColumns } from '#lib/server/links.ts';
import { shortUrl } from '#lib/short-url.ts';
import type { WebhookEvent } from '#lib/webhooks.ts';
import { deliverSoon } from './deliver.ts';

/** How many links are read at once. SQLite takes only so many ids, and a domain can have any number. */
const BATCH = 500;

const listeners = (organizationId: string, event: WebhookEvent) =>
	db
		.select({ id: webhook.id, events: webhook.events })
		.from(webhook)
		.where(and(eq(webhook.organizationId, organizationId), isNull(webhook.disabledAt)))
		.all()
		.filter(({ events }) => events.includes(event))
		.map(({ id }) => id);

const read = (linkIds: string[]) =>
	showLinks(db.select(shownColumns).from(link).where(inArray(link.id, linkIds)).all());

/** What is sent, and the id that names the event. */
export function compose(event: WebhookEvent, data: WebhookData, test = false) {
	const eventId = `evt_${randomUUID().replaceAll('-', '')}`;
	const createdAt = new Date();
	const body = JSON.stringify({
		id: eventId,
		event,
		createdAt: createdAt.toISOString(),
		...(test && { test }),
		data
	});
	return { eventId, event, body, test, createdAt };
}

function announce(webhookIds: string[], event: WebhookEvent, data: WebhookData) {
	const composed = compose(event, data);
	db.insert(webhookDelivery)
		.values(
			webhookIds.map((webhookId) => ({
				...composed,
				webhookId,
				nextAttemptAt: composed.createdAt
			}))
		)
		.run();
}

/** Links that are deleted have to be announced before they are, and others after the change. */
export function announceLinks(
	organizationId: string,
	event: Exclude<WebhookEvent, 'link.clicked'>,
	linkIds: string[]
) {
	if (linkIds.length === 0) return;
	const webhookIds = listeners(organizationId, event);
	if (webhookIds.length === 0) return;
	for (let start = 0; start < linkIds.length; start += BATCH) {
		for (const shown of read(linkIds.slice(start, start + BATCH))) {
			announce(webhookIds, event, { link: shown });
		}
	}
	deliverSoon(webhookIds);
}

export function announceClick(
	organizationId: string,
	linkId: string,
	click: Omit<Click, 'organizationId' | 'linkId' | 'hour' | 'bot'> & { createdAt: Date }
) {
	const webhookIds = listeners(organizationId, 'link.clicked');
	if (webhookIds.length === 0) return;
	const [shown] = read([linkId]);
	if (!shown) return;
	const described: WebhookClick = {
		at: click.createdAt.toISOString(),
		url: shortUrl(ORIGIN, click.hostname, click.path),
		source: click.site || null,
		utm_source: click.utmSource || null,
		utm_medium: click.utmMedium || null,
		utm_campaign: click.utmCampaign || null,
		utm_term: click.utmTerm || null,
		utm_content: click.utmContent || null,
		browser: click.browser || null,
		os: click.os || null,
		device: click.device || null,
		country: click.country || null,
		region: click.region || null,
		city: click.city || null
	};
	announce(webhookIds, 'link.clicked', { link: shown, click: described });
	deliverSoon(webhookIds);
}
