/** What a webhook can be told about, in the order the pages list it. */
export const webhookEvents = [
	'link.created',
	'link.updated',
	'link.deleted',
	'link.clicked'
] as const;
export type WebhookEvent = (typeof webhookEvents)[number];

export const eventLabels: Record<WebhookEvent, string> = {
	'link.created': 'A link is created',
	'link.updated': 'A link is changed or archived',
	'link.deleted': 'A link is deleted',
	'link.clicked': 'A link is clicked'
};

export const isWebhookEvent = (value: string): value is WebhookEvent =>
	webhookEvents.includes(value as WebhookEvent);

export const MAX_WEBHOOK_NAME_LENGTH = 50;
/** Each click is stored once for every webhook that wants it, so there can't be any number. */
export const MAX_WEBHOOKS = 20;
/** After how many events in a row that never arrived bub turns a webhook off. */
export const MAX_FAILURES = 20;

export type DeliveryState = 'delivered' | 'waiting' | 'retrying' | 'failed' | 'canceled';
