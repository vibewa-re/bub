/**
 * Sends what waits in the table `webhook_delivery`. An event stays due until its outcome is
 * stored, so one that bub was sending when it stopped is sent again. Receivers can get an event
 * twice because of that, and tell by its id.
 */
import { createHmac } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { and, asc, eq, gt, isNotNull, isNull, lt, lte, notInArray, or, sql } from 'drizzle-orm';
import { isAdminRole } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { member, organization, user, webhook, webhookDelivery } from '#lib/server/db/schema.ts';
import { isEmailOn } from '#lib/server/email/config.ts';
import { sendEmailInBackground } from '#lib/server/email/deliver.ts';
import { webhookDisabledMessage } from '#lib/server/email/messages.ts';
import { requestPublicly } from '#lib/server/public-request.ts';
import { unseal } from '#lib/server/sealed.ts';
import { MAX_FAILURES } from '#lib/webhooks.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** How long to wait after each try that failed. After the last of them, bub gives up. */
const RETRY_AFTER = [MINUTE, 10 * MINUTE, HOUR, 6 * HOUR];
const TIMEOUT = 10_000;
/** So that one that is slow or down neither holds up the others nor gets flooded. */
const AT_ONCE = 4;
/** How often to look for what is due again. New events don't wait for that. */
const INTERVAL = 10_000;

/** How much of an answer is kept, in bytes. */
const MAX_RESPONSE = 2000;
/** How many deliveries of a webhook that bub is done with are kept, and how long any is. */
const KEPT = 100;
const KEPT_FOR = 7 * 24 * HOUR;

export const SECRET_START = 'whsec_';

type Outcome = { status: number | null; response: string | null; error: string | null };

/** What is being sent right now, by webhook. */
const running = new Map<string, Set<string>>();
const stopping = new AbortController();

export function startWebhooks() {
	const look = () => {
		deliverSoon(
			db
				.select({ id: webhook.id })
				.from(webhook)
				.all()
				.map(({ id }) => id)
		);
	};
	forgetOld();
	look();
	const timers = [setInterval(look, INTERVAL), setInterval(forgetOld, 5 * MINUTE)];
	for (const timer of timers) timer.unref();
	// A slow receiver would keep bub from stopping.
	process.once('sveltekit:shutdown', () => {
		for (const timer of timers) clearInterval(timer);
		stopping.abort();
	});
}

/** Sends what is due, once the current transaction is through. */
export function deliverSoon(webhookIds: string[]) {
	setImmediate(() => {
		for (const id of webhookIds) deliverNext(id);
	});
}

function deliverNext(webhookId: string) {
	if (stopping.signal.aborted) return;
	const active = running.get(webhookId) ?? new Set<string>();
	if (active.size >= AT_ONCE) return;
	const due = db
		.select({ id: webhookDelivery.id })
		.from(webhookDelivery)
		.where(
			and(
				eq(webhookDelivery.webhookId, webhookId),
				lte(webhookDelivery.nextAttemptAt, new Date()),
				notInArray(webhookDelivery.id, [...active])
			)
		)
		.orderBy(asc(webhookDelivery.nextAttemptAt))
		.limit(AT_ONCE - active.size)
		.all();
	if (due.length === 0) return;

	running.set(webhookId, active);
	const done = (id: string) => {
		active.delete(id);
		if (active.size === 0) running.delete(webhookId);
	};
	for (const { id } of due) {
		active.add(id);
		attempt(id).then(
			() => {
				done(id);
				deliverNext(webhookId);
			},
			(cause: unknown) => {
				// Still due, so the next look at the list tries again.
				done(id);
				console.error('An event could not be sent to a webhook.', cause);
			}
		);
	}
}

/** Sends one delivery and stores how that went. Returns null if it is gone or bub is stopping. */
export async function attempt(deliveryId: string): Promise<Outcome | null> {
	const found = db
		.select({
			eventId: webhookDelivery.eventId,
			body: webhookDelivery.body,
			url: webhook.url,
			secret: webhook.secret
		})
		.from(webhookDelivery)
		.innerJoin(webhook, eq(webhook.id, webhookDelivery.webhookId))
		.where(eq(webhookDelivery.id, deliveryId))
		.get();
	if (!found) return null;
	const outcome = await send(found);
	if (stopping.signal.aborted) return null;
	store(deliveryId, outcome);
	return outcome;
}

async function send(delivery: {
	eventId: string;
	body: string;
	url: string;
	secret: string;
}): Promise<Outcome> {
	const failed = (error: string) => ({ status: null, response: null, error });
	const secret = await unseal<{ secret: string }>(delivery.secret, 'The secret of a webhook');
	if (!secret) return failed("The secret can't be read anymore. Create a new one.");

	const timeout = AbortSignal.timeout(TIMEOUT);
	try {
		const response = await requestPublicly(new URL(delivery.url), {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				'content-length': String(Buffer.byteLength(delivery.body)),
				...signatureHeaders(secret.secret, delivery.eventId, delivery.body)
			},
			body: delivery.body,
			signal: AbortSignal.any([timeout, stopping.signal])
		});
		const status = response.statusCode ?? 0;
		return { status, response: await startOf(response), error: null };
	} catch (cause) {
		if (timeout.aborted) return failed(`No answer within ${TIMEOUT / 1000} seconds`);
		return failed(cause instanceof Error ? cause.message : 'Unknown error');
	}
}

/** As https://www.standardwebhooks.com has it, so that receivers can check it with a library. */
function signatureHeaders(secret: string, id: string, body: string) {
	const timestamp = String(Math.floor(Date.now() / 1000));
	const signature = createHmac('sha256', Buffer.from(secret.slice(SECRET_START.length), 'base64'))
		.update(`${id}.${timestamp}.${body}`)
		.digest('base64');
	return {
		'webhook-id': id,
		'webhook-timestamp': timestamp,
		'webhook-signature': `v1,${signature}`
	};
}

/** The start of an answer. The status has arrived by then, so it doesn't matter if this fails. */
async function startOf(response: IncomingMessage): Promise<string> {
	const chunks: Buffer[] = [];
	let size = 0;
	try {
		// Leaving the loop early also closes the connection.
		for await (const chunk of response as AsyncIterable<Buffer>) {
			chunks.push(chunk);
			size += chunk.length;
			if (size >= MAX_RESPONSE) break;
		}
	} catch {
		// What came until then is good enough.
	}
	return Buffer.concat(chunks).subarray(0, MAX_RESPONSE).toString();
}

export const hasArrived = ({ status }: Pick<Outcome, 'status'>) =>
	status !== null && status >= 200 && status < 300;

function store(deliveryId: string, outcome: Outcome) {
	const arrived = hasArrived(outcome);
	const now = Date.now();
	const disabled = db.transaction((tx) => {
		const found = tx
			.select({
				test: webhookDelivery.test,
				attempts: webhookDelivery.attempts,
				webhookId: webhook.id,
				failures: webhook.failures,
				disabledAt: webhook.disabledAt
			})
			.from(webhookDelivery)
			.innerJoin(webhook, eq(webhook.id, webhookDelivery.webhookId))
			.where(eq(webhookDelivery.id, deliveryId))
			.get();
		if (!found) return null;

		const wait = RETRY_AFTER[found.attempts];
		// A webhook that was turned off meanwhile gets nothing more.
		const again = !arrived && !found.test && !found.disabledAt && wait !== undefined;
		tx.update(webhookDelivery)
			.set({
				...outcome,
				attempts: found.attempts + 1,
				nextAttemptAt: again ? new Date(now + wait) : null,
				deliveredAt: arrived ? new Date(now) : null
			})
			.where(eq(webhookDelivery.id, deliveryId))
			.run();
		if (found.test || again || found.disabledAt) return null;

		const own = eq(webhook.id, found.webhookId);
		if (arrived) {
			tx.update(webhook)
				.set({ failures: 0 })
				.where(and(own, gt(webhook.failures, 0)))
				.run();
			return null;
		}
		const failures = found.failures + 1;
		tx.update(webhook).set({ failures }).where(own).run();
		if (failures < MAX_FAILURES) return null;
		disableWebhook(found.webhookId);
		return found.webhookId;
	});
	if (disabled) tellAdmins(disabled);
}

/** Turns a webhook off, along with everything that still waits for it. */
export function disableWebhook(webhookId: string) {
	db.transaction((tx) => {
		tx.update(webhook)
			.set({ disabledAt: new Date() })
			.where(and(eq(webhook.id, webhookId), isNull(webhook.disabledAt)))
			.run();
		tx.update(webhookDelivery)
			.set({ nextAttemptAt: null })
			.where(
				and(eq(webhookDelivery.webhookId, webhookId), isNotNull(webhookDelivery.nextAttemptAt))
			)
			.run();
	});
}

function tellAdmins(webhookId: string) {
	if (!isEmailOn()) return;
	const rows = db
		.select({
			id: webhook.id,
			name: webhook.name,
			url: webhook.url,
			organization: organization.name,
			slug: organization.slug,
			email: user.email,
			role: member.role
		})
		.from(webhook)
		.innerJoin(organization, eq(organization.id, webhook.organizationId))
		.innerJoin(member, eq(member.organizationId, organization.id))
		.innerJoin(user, eq(user.id, member.userId))
		.where(eq(webhook.id, webhookId))
		.all();
	for (const { email, role, ...about } of rows) {
		if (isAdminRole(role)) sendEmailInBackground(webhookDisabledMessage(email, about));
	}
}

/** Events tell of single clicks, which bub doesn't keep otherwise, so they don't stay for long. */
function forgetOld() {
	db.delete(webhookDelivery)
		.where(
			or(
				lt(webhookDelivery.createdAt, new Date(Date.now() - KEPT_FOR)),
				sql`${webhookDelivery.id} IN (
					SELECT id FROM (
						SELECT id, row_number() OVER (PARTITION BY webhook_id ORDER BY created_at DESC) AS place
						FROM webhook_delivery WHERE next_attempt_at IS NULL
					) WHERE place > ${KEPT}
				)`
			)
		)
		.run();
}
