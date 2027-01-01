import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { webhookPayloads, type WebhookData } from '../src/lib/api/webhooks.ts';
import { webhookSamples } from '../src/lib/webhook-samples.ts';
import type { WebhookEvent } from '../src/lib/webhooks.ts';
import { emailOf, startInstance, type Instance, type Visitor } from './support/instance.ts';
import { MAIL_LOGIN, startMailServer } from './support/mail-server.ts';

type Payload = {
	id: string;
	event: WebhookEvent;
	createdAt: string;
	test?: true;
	data: WebhookData;
};
type Received = { path: string; headers: IncomingHttpHeaders; body: string; payload: Payload };
type Delivery = {
	id: string;
	attempts: number;
	next_attempt_at: number | null;
	delivered_at: number | null;
	status: number | null;
	response: string | null;
	error: string | null;
};

const ALL = ['link.created', 'link.updated', 'link.deleted', 'link.clicked'];
const PAGE = '/o/market/settings/webhooks';

let bub: Instance;
let mail: Awaited<ReturnType<typeof startMailServer>>;
let owner: Visitor;
let domain: string;

/** Stands in for the sites at https://*.test. */
let receiver: Server;
let received: Received[] = [];
/** What paths answer with other than 200. */
const answers: Record<string, number | 'endless'> = { '/broken': 500, '/endless': 'endless' };

beforeAll(async () => {
	receiver = createServer((request, response) => {
		const chunks: Buffer[] = [];
		request.on('data', (chunk: Buffer) => chunks.push(chunk));
		request.on('end', () => {
			const body = Buffer.concat(chunks).toString();
			const payload = JSON.parse(body) as Payload;
			received.push({ path: request.url!, headers: request.headers, body, payload });
			const answer = answers[request.url!] ?? 200;
			if (answer === 'endless') response.writeHead(200).write('never done');
			else if (answer === 302) response.writeHead(302, { location: '/elsewhere' }).end();
			else response.writeHead(answer).end(answer === 200 ? 'thanks' : 'out of order');
		});
	}).listen(0, '127.0.0.1');
	await once(receiver, 'listening');
	[bub, mail] = await Promise.all([
		startInstance({
			TEST_PICTURES: `http://127.0.0.1:${(receiver.address() as AddressInfo).port}`
		}),
		startMailServer()
	]);
	await bub.setOutdated('hooks.test', '93.184.216.34');
	await bub.pointHere('internal.test');
	owner = await bub.signUp('Owner');
	await bub.createOrganization(owner, 'Market');
	domain = await addDomain('go.localhost');
});
afterAll(async () => {
	await Promise.all([bub.stop(), mail.stop()]);
	receiver.closeAllConnections();
	receiver.close();
});

beforeEach(() => {
	bub.db.exec('DELETE FROM webhook; DELETE FROM link');
	received = [];
});

async function addDomain(hostname: string, slug = 'market') {
	const reply = await owner.submit(`/o/${slug}/domains`, { hostname });
	expect(reply.status).toBe(303);
	return reply.location!.split('/').at(-1)!;
}

const fieldsFor = (url: string, events = ALL) => ({
	name: 'Hook',
	url,
	...Object.fromEntries(events.map((event) => [`event-${event}`, 'on']))
});

/** Creates a webhook and returns its id and secret. */
async function addWebhook(path = '/hook', events = ALL, host = 'hooks.test') {
	const reply = await owner.submit(`${PAGE}?/create`, fieldsFor(`https://${host}${path}`, events));
	expect(reply.status).toBe(200);
	const [secret] = /whsec_[\w+/=]{32}/.exec(reply.body) ?? [];
	expect(secret, 'the page shows the secret').toBeTruthy();
	const id = bub.db
		.prepare('SELECT id FROM webhook ORDER BY rowid DESC LIMIT 1')
		.pluck()
		.get() as string;
	return { id, secret: secret! };
}

async function addLink(path: string, fields: Record<string, string> = {}, on = domain) {
	const reply = await owner.submit('/o/market/links/new', {
		domain: on,
		destination: 'https://example.com/',
		path: `/${path}`,
		...fields
	});
	expect(reply.status).toBe(303);
	return bub.db.prepare('SELECT id FROM link ORDER BY rowid DESC LIMIT 1').pluck().get() as string;
}

/** Waits for this many events and returns what they are, in the order they happened. */
async function events(count: number) {
	await expect.poll(() => received.length, { timeout: 5000 }).toBeGreaterThanOrEqual(count);
	expect(received).toHaveLength(count);
	for (const { payload } of received) {
		expect(webhookPayloads[payload.event].parse(payload)).toEqual(payload);
	}
	return received.map(({ payload }) => payload);
}

const deliveries = () =>
	bub.db.prepare<[], Delivery>('SELECT * FROM webhook_delivery ORDER BY rowid').all();
const webhookRow = () =>
	bub.db
		.prepare<[], { failures: number; disabled_at: number | null; secret: string }>(
			'SELECT * FROM webhook'
		)
		.get()!;

describe('links', () => {
	test('are announced when they are created, changed, archived and deleted', async () => {
		await addWebhook();
		const link = await addLink('menu', { password: 'hidden-password' });
		const [created] = await events(1);
		expect(created).toMatchObject({
			event: 'link.created',
			data: { link: { id: link, url: expect.stringContaining('go.localhost') as string } }
		});
		expect(created.data.link).toMatchObject({ path: 'menu', hasPassword: true, archived: false });
		expect(received[0].body).not.toContain('password"');

		const page = `/o/market/links/${link}`;
		await owner.submit(`${page}?/save`, { destination: 'https://example.org/', path: '/menu' });
		expect((await events(2))[1]).toMatchObject({
			event: 'link.updated',
			data: { link: { destination: 'https://example.org/' } }
		});
		await owner.submit(`${page}?/archive`);
		expect((await events(3))[2]).toMatchObject({
			event: 'link.updated',
			data: { link: { archived: true, state: 'archived' } }
		});
		await owner.submit(`${page}?/delete`);
		expect((await events(4))[3]).toMatchObject({
			event: 'link.deleted',
			data: { link: { id: link, path: 'menu' } }
		});
	});

	test('are announced one by one when several change at once', async () => {
		const links = [await addLink('one'), await addLink('two')];
		await owner.submit(`/o/market/links/${links[0]}?/archive`);
		await addWebhook();

		// The first is archived already, so nothing happens to it.
		await owner.submit('/o/market?/archive', { links: links.join() });
		expect((await events(1))[0].data.link.id).toBe(links[1]);
		await owner.submit('/o/market?/delete', { links: links.join() });
		const all = await events(3);
		expect(all.slice(1).map(({ event }) => event)).toEqual(['link.deleted', 'link.deleted']);
	});

	test('are announced when their domain is deleted, also those that only lose an alias', async () => {
		const other = await addDomain('old.localhost');
		const gone = await addLink('gone', {}, other);
		const form = new URLSearchParams([
			['domain', domain],
			['destination', 'https://example.com/'],
			['path', '/stays'],
			['path', '/alias'],
			['aliasDomain', other]
		]);
		expect((await owner.submit('/o/market/links/new', form)).status).toBe(303);
		await addWebhook();

		await owner.submit(`/o/market/domains/${other}?/delete`);
		const happened = await events(2);
		expect(happened.find(({ event }) => event === 'link.deleted')?.data.link.id).toBe(gone);
		expect(happened.find(({ event }) => event === 'link.updated')?.data.link).toMatchObject({
			path: 'stays',
			aliases: []
		});
	});

	test('are not announced to another organization, or for events nobody chose', async () => {
		await bub.createOrganization(owner, 'Elsewhere');
		await owner.submit(
			'/o/elsewhere/settings/webhooks?/create',
			fieldsFor('https://hooks.test/elsewhere')
		);
		await addWebhook('/hook', ['link.deleted']);
		const link = await addLink('quiet');
		await bub.open('go.localhost', '/quiet');
		await owner.submit(`/o/market/links/${link}?/delete`);
		expect((await events(1))[0].event).toBe('link.deleted');
		expect(received[0].path).toBe('/hook');
		expect(deliveries()).toHaveLength(1);
	});
});

test('clicks say what the analytics know, and nothing about who it was', async () => {
	await addLink('menu', { maxUses: '5' });
	await addWebhook('/hook', ['link.clicked']);
	await bub.open('go.localhost', '/menu', { userAgent: 'Slackbot-LinkExpanding 1.0' });
	await bub.open('go.localhost', '/menu?utm_campaign=winter', {
		referrer: 'https://www.example.org/private/page'
	});

	const [clicked] = await events(1);
	expect(clicked.data.click).toMatchObject({
		source: 'example.org',
		utm_campaign: 'winter',
		utm_source: null,
		browser: 'Chrome',
		os: 'Windows',
		device: 'Desktop'
	});
	expect(clicked.data.click!.url).toMatch(/go\.localhost(:\d+)?\/menu$/);
	expect(clicked.data.link.uses).toBe(1);
	expect(received[0].body).not.toMatch(/Mozilla|private|"10\.\d/);
});

describe('a request', () => {
	test('is signed, with a secret that is only shown once and can be replaced', async () => {
		const { id, secret } = await addWebhook();
		const verify = (key: string) => {
			const { headers, body, payload } = received.at(-1)!;
			expect(headers['webhook-id']).toBe(payload.id);
			expect(Math.abs(Date.now() / 1000 - Number(headers['webhook-timestamp']))).toBeLessThan(10);
			const signed = `${payload.id}.${String(headers['webhook-timestamp'])}.${body}`;
			const expected = createHmac('sha256', Buffer.from(key.replace('whsec_', ''), 'base64'))
				.update(signed)
				.digest('base64');
			expect(headers['webhook-signature']).toBe(`v1,${expected}`);
		};
		await addLink('first');
		await events(1);
		verify(secret);
		for (const page of [PAGE, `${PAGE}/${id}`]) {
			expect((await owner.get(page)).body).not.toContain(secret);
		}
		expect(webhookRow().secret).not.toContain(secret);

		const reply = await owner.submit(`${PAGE}/${id}?/secret`);
		const [replaced] = /whsec_[\w+/=]{32}/.exec(reply.body)!;
		expect(replaced).not.toBe(secret);
		await addLink('second');
		await events(2);
		verify(replaced);
	});

	test('passes the check that the guide has code for, unless something was changed', async () => {
		const { code } = webhookSamples.find(({ value }) => value === 'javascript')!;
		const { verifyWebhook } = (await import(
			`data:text/javascript,${encodeURIComponent(code)}`
		)) as {
			verifyWebhook: (secret: string, headers: IncomingHttpHeaders, body: string) => Payload;
		};
		const { secret } = await addWebhook();
		await addLink('checked');
		await events(1);
		const [{ headers, body, payload }] = received;
		expect(verifyWebhook(secret, headers, body)).toEqual(payload);

		expect(() => verifyWebhook(secret, headers, `${body} `)).toThrow('Wrong signature');
		expect(() => verifyWebhook('whsec_YnViLWV4YW1wbGUta2V5LTI0LWJ5dGVz', headers, body)).toThrow(
			'Wrong signature'
		);
		expect(() => verifyWebhook(secret, { ...headers, 'webhook-id': 'evt_x' }, body)).toThrow(
			'Wrong signature'
		);
		expect(() => verifyWebhook(secret, {}, body)).toThrow('Not signed');
		const old = { ...headers, 'webhook-timestamp': '1767225600' };
		expect(() => verifyWebhook(secret, old, body)).toThrow('Too old');
	});

	test('only goes to public addresses, over HTTPS', async () => {
		for (const url of ['http://hooks.test/', 'https://hooks.test:8443/', 'nonsense://x', '']) {
			expect((await owner.submit(`${PAGE}?/create`, fieldsFor(url))).status, url).toBe(400);
		}
		await addWebhook('/hook', ALL, 'internal.test');
		await addWebhook('/hook', ALL, '169.254.169.254');
		await addLink('menu');
		await expect.poll(() => deliveries().map(({ attempts }) => attempts)).toEqual([1, 1]);
		for (const { error } of deliveries()) expect(error).toBe('Not a public address');
		expect(received).toHaveLength(0);
	});

	test('needs a name and an event', async () => {
		const fields = fieldsFor('https://hooks.test/');
		expect((await owner.submit(`${PAGE}?/create`, { ...fields, name: ' ' })).status).toBe(400);
		const none = fieldsFor('https://hooks.test/', []);
		expect((await owner.submit(`${PAGE}?/create`, none)).status).toBe(400);
	});
});

describe('an event that does not arrive', () => {
	test('is sent again later, as the same event', async () => {
		answers['/flaky'] = 302;
		await addWebhook('/flaky');
		await addLink('menu');
		await expect.poll(() => deliveries()[0]?.attempts).toBe(1);
		const [waiting] = deliveries();
		expect(waiting).toMatchObject({ status: 302, delivered_at: null });
		expect(waiting.next_attempt_at! - Date.now()).toBeGreaterThan(50_000);

		answers['/flaky'] = 200;
		bub.db.prepare('UPDATE webhook_delivery SET next_attempt_at = 1').run();
		await expect.poll(() => deliveries()[0].attempts, { timeout: 15_000 }).toBe(2);
		expect(deliveries()[0]).toMatchObject({
			status: 200,
			response: 'thanks',
			next_attempt_at: null
		});
		const [first, second] = await events(2);
		expect(second).toEqual(first);
	});

	test('counts as a failure in the end, and enough of them turn the webhook off', async () => {
		await owner.submit('/admin/email?/test', {
			provider: 'smtp',
			host: '127.0.0.1',
			port: String(mail.port),
			security: 'none',
			...MAIL_LOGIN,
			fromName: 'bub',
			fromAddress: 'bub@example.com'
		});
		const code = await mail.find(emailOf('Owner'), /Enter (\d{6}) in/);
		expect((await owner.submit('/admin/email?/confirm', { code })).status).toBe(303);
		bub.db.prepare('UPDATE user SET email_verified = 1').run();

		const { id } = await addWebhook('/broken');
		await addLink('one');
		await addLink('two');
		await expect.poll(() => deliveries().map(({ attempts }) => attempts)).toEqual([1, 1]);
		expect(webhookRow().failures).toBe(0);

		// As if this was the last try for the first, after many that failed before.
		bub.db.prepare('UPDATE webhook SET failures = 19').run();
		bub.db
			.prepare('UPDATE webhook_delivery SET attempts = 4, next_attempt_at = 1 WHERE id = ?')
			.run(deliveries()[0].id);
		await expect.poll(() => webhookRow().disabled_at, { timeout: 15_000 }).not.toBeNull();
		for (const { next_attempt_at } of deliveries()) expect(next_attempt_at).toBeNull();
		await mail.find(emailOf('Owner'), new RegExp(`(settings/webhooks/${id})`));

		// While it is off, nothing is kept for later.
		await addLink('three');
		expect(deliveries()).toHaveLength(2);
		await owner.submit(`${PAGE}/${id}?/on`);
		expect(webhookRow()).toMatchObject({ failures: 0, disabled_at: null });
		await addLink('four');
		expect(deliveries()).toHaveLength(3);
	});

	test('does not end bub when the answer never does', async () => {
		await addWebhook('/endless');
		await addLink('menu');
		await expect.poll(() => deliveries()[0]?.attempts, { timeout: 15_000 }).toBe(1);
		expect(deliveries()[0]).toMatchObject({ status: 200, response: 'never done' });
		expect((await owner.get(PAGE)).status).toBe(200);
	});
});

test('admins can try a webhook with made-up data, which never counts as a failure', async () => {
	const { id } = await addWebhook('/broken');
	const reply = await owner.submit(`${PAGE}/${id}?/test`, { event: 'link.clicked' });
	expect(reply.status).toBe(200);
	const [sent] = await events(1);
	expect(sent).toMatchObject({ event: 'link.clicked', test: true });
	expect(deliveries()).toMatchObject([{ attempts: 1, status: 500, next_attempt_at: null }]);
	expect(webhookRow().failures).toBe(0);

	const page = (await owner.get(`${PAGE}/${id}`)).body;
	expect(page).toContain('Answered with 500');
	expect(page).toContain('out of order');
});

test('the documentation has the same code as the pages, and examples that are right', () => {
	const docs = readFileSync('docs/webhooks.md', 'utf8');
	for (const { code } of webhookSamples) expect(docs).toContain(code);

	const example = (name: string) => new RegExp(`^- ${name}: \`(.+)\`$`, 'm').exec(docs)![1];
	const key = Buffer.from(example('Secret').replace('whsec_', ''), 'base64');
	const signed = ['`webhook-id`', '`webhook-timestamp`', 'Body'].map(example).join('.');
	const expected = createHmac('sha256', key).update(signed).digest('base64');
	expect(example('`webhook-signature`')).toBe(`v1,${expected}`);

	const payload = JSON.parse(/```json\n([^]+?)\n```/.exec(docs)![1]) as Payload;
	expect(webhookPayloads[payload.event].parse(payload)).toEqual(payload);
});
