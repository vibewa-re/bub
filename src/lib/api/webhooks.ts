/**
 * What bub sends to webhooks. `openapi.ts` describes it from here. The same promise as for the API
 * applies: fields may be added, but never removed, renamed or given another meaning.
 */
import * as z from 'zod';
import type { WebhookEvent } from '../webhooks.ts';
import { Link } from './operations.ts';

const moment = z.iso.datetime();
const known = z.string().nullable();

/** Without the number of clicks, which takes too long to add up each time a link is opened. */
const WebhookLink = Link.omit({ clicks: true }).meta({
	id: 'WebhookLink',
	description: 'The link right after the event, or right before it was deleted.'
});

const WebhookClick = z
	.object({
		at: moment,
		url: z.string().describe('The short link that was opened, without its query.'),
		source: known.describe('The site that the visitor came from.'),
		utm_source: known,
		utm_medium: known,
		utm_campaign: known,
		utm_term: known,
		utm_content: known,
		browser: known,
		os: known,
		device: known,
		country: known.describe('A code of two letters, such as `US`.'),
		region: known,
		city: known
	})
	.meta({ id: 'WebhookClick', description: 'Whatever is not known is null.' });

const envelope = <Event extends WebhookEvent, Data extends z.ZodType>(event: Event, data: Data) =>
	z.object({
		id: z.string().describe('The same when bub sends the event again. Also in `webhook-id`.'),
		event: z.literal(event),
		createdAt: moment.describe('When it happened, which can be a while before it arrives.'),
		test: z.literal(true).optional().describe('Only there if an admin sent made-up data.'),
		data
	});

const aboutLink = z.object({ link: WebhookLink });

export const webhookPayloads = {
	'link.created': envelope('link.created', aboutLink),
	'link.updated': envelope('link.updated', aboutLink),
	'link.deleted': envelope('link.deleted', aboutLink),
	'link.clicked': envelope('link.clicked', z.object({ link: WebhookLink, click: WebhookClick }))
} satisfies Record<WebhookEvent, z.ZodType>;

export type WebhookLink = z.input<typeof WebhookLink>;
export type WebhookClick = z.input<typeof WebhookClick>;
export type WebhookData = { link: WebhookLink; click?: WebhookClick };

/** Made-up data to try a webhook with. */
export function sampleData(event: WebhookEvent): WebhookData {
	const at = new Date().toISOString();
	const link: WebhookLink = {
		id: '00000000-0000-4000-8000-000000000001',
		url: 'https://go.example.com/menu',
		domainId: '00000000-0000-4000-8000-000000000002',
		path: 'menu',
		aliases: [],
		destination: 'https://example.com/menu',
		indexable: false,
		hasPassword: false,
		maxUses: null,
		uses: 0,
		startsAt: null,
		expiresAt: null,
		expiredUrl: null,
		archived: false,
		state: 'active',
		folderId: null,
		tagIds: [],
		createdAt: at
	};
	if (event !== 'link.clicked') return { link };
	return {
		link,
		click: {
			at,
			url: link.url,
			source: 'example.org',
			utm_source: null,
			utm_medium: null,
			utm_campaign: 'winter',
			utm_term: null,
			utm_content: null,
			browser: 'Firefox',
			os: 'Linux',
			device: 'Desktop',
			country: 'US',
			region: 'Oregon',
			city: 'Portland'
		}
	};
}
