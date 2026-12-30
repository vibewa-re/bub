import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { statOf, tableOf } from './support/analytics.ts';
import { PASSWORD, startInstance, type Instance, type Visitor } from './support/instance.ts';

let bub: Instance;
let owner: Visitor;
let domain: string;

const host = 'go.localhost';
const MINUTE = 60_000;
const fromNow = (minutes: number) => new Date(Date.now() + minutes * MINUTE).toISOString();

beforeAll(async () => {
	bub = await startInstance();
	owner = await bub.signUp('Owner');
	await bub.createOrganization(owner, 'Market');
	const reply = await owner.submit('/o/market/domains', { hostname: host });
	domain = reply.location!.split('/').pop()!;
});
afterAll(() => bub.stop());

let counter = 0;
const destination = 'https://example.com/secret';

/** Creates a link with a path of its own. */
async function addLink(options: Record<string, string>, visitor = owner) {
	const path = `/link${++counter}`;
	const fields = { destination, path, ...options };
	const reply = await visitor.submit('/o/market/links/new', { ...fields, domain });
	expect(reply.status).toBe(303);
	const id = bub.db
		.prepare('SELECT link_id FROM link_path WHERE path = ?')
		.pluck()
		.get(path.slice(1)) as string;
	const analytics = async () => (await owner.get(`/o/market/links/${id}?period=all`)).body;
	return {
		id,
		path,
		open: (options?: Parameters<Instance['open']>[2]) => bub.open(host, path, options),
		/** Saves the link with these options, and all others off. */
		save: (options: Record<string, string>) =>
			owner.submit(`/o/market/links/${id}?/save`, { destination, path, ...options }),
		analytics,
		/** By people, as the page of the link counts them. */
		clicks: async () => Number(statOf(await analytics(), 'Clicks') ?? 0),
		row: async () =>
			(await owner.get(`/o/market?q=${path.slice(1)}`)).body
				.split('<li')
				.find((item) => item.includes(id))!
	};
}

const cookieOf = (reply: { headers: { 'set-cookie'?: string[] } }) =>
	reply.headers['set-cookie']![0].split(';')[0];

describe('a password', () => {
	const password = 'päss "word"';

	test('is asked for before anything about the destination is given away', async () => {
		const link = await addLink({ password });
		for (const method of ['GET', 'HEAD']) {
			const reply = await link.open({ method });
			expect(reply.status).toBe(200);
			expect(reply.headers.location).toBeUndefined();
			expect(reply.headers['cache-control']).toBe('no-store');
			expect(reply.body).not.toContain(destination);
		}
		expect((await link.open()).body).toContain('<form method="post">');
		expect(await link.clicks()).toBe(0);
	});

	test('leads on when right, and is remembered by a cookie for every path', async () => {
		const link = await addLink({ password });
		const reply = await link.open({ form: { password } });
		expect(reply).toMatchObject({ status: 302, headers: { location: destination } });
		expect(reply.headers['set-cookie']![0]).toMatch(/Path=\/; HttpOnly; SameSite=Lax/);
		expect(await link.clicks()).toBe(1);

		const cookie = cookieOf(reply);
		expect(await link.open({ headers: { cookie } })).toMatchObject({ status: 302 });
		expect(await link.clicks()).toBe(2);
		expect(await link.open({ headers: { cookie: `${cookie}x` } })).toMatchObject({ status: 200 });

		const other = await addLink({ password });
		const moved = cookie.replace(link.id, other.id);
		expect(await other.open({ headers: { cookie: moved } })).toMatchObject({ status: 200 });
	});

	test('is refused when wrong', async () => {
		const link = await addLink({ password });
		for (const form of [{ password: 'nope' }, { password: '' }, {}] as Record<string, string>[]) {
			const reply = await link.open({ form });
			expect(reply.status).toBe(403);
			expect(reply.headers['set-cookie']).toBeUndefined();
			expect(reply.body).toContain('That password is wrong');
		}
		const odd = await link.open({ form: { password }, headers: { 'content-type': 'text/plain' } });
		expect(odd.status).toBe(403);
		expect(await link.clicks()).toBe(0);
	});

	test("can't be guessed quickly, however many attempts are sent at once", async () => {
		const link = await addLink({ password });
		const headers = { 'x-test-address': '192.0.2.7' };
		const guesses = await Promise.all(
			Array.from({ length: 8 }, () => link.open({ form: { password: 'nope' }, headers }))
		);
		expect(guesses.map(({ status }) => status).sort()).toEqual([
			...Array<number>(5).fill(403),
			...Array<number>(3).fill(429)
		]);
		expect(await link.open({ form: { password }, headers })).toMatchObject({ status: 429 });
		expect(await link.open({ form: { password } })).toMatchObject({ status: 302 });
	});

	test("doesn't lock out people who know it and share an address", async () => {
		const link = await addLink({ password });
		const headers = { 'x-test-address': '192.0.2.8' };
		for (let person = 0; person < 7; person++) {
			expect(await link.open({ form: { password }, headers })).toMatchObject({ status: 302 });
		}
		for (let guess = 0; guess < 5; guess++) {
			expect(await link.open({ form: { password: 'no' }, headers })).toMatchObject({ status: 403 });
		}
		expect(await link.open({ form: { password }, headers })).toMatchObject({ status: 429 });
	});

	test('keeps where the visitor came from, without letting it into the page', async () => {
		const link = await addLink({ password });
		const referrer = 'https://news.example/?a="><script>&b=1';
		const { body } = await link.open({ referrer });
		expect(body).toContain('value="https://news.example/?a=&quot;>&lt;script>&amp;b=1"');

		await link.open({
			form: { password, referrer: 'https://news.example/' },
			referrer: `https://${host}${link.path}`
		});
		expect(tableOf(await link.analytics(), 'Came from')).toEqual(['news.example: 1']);
	});

	test("only says whose link it is when the organization's admins want that", async () => {
		const link = await addLink({ password });
		const settings = '/o/market/settings';
		const picture = new FormData();
		const png = Buffer.from('\x89PNG\r\n\x1a\nicon', 'latin1');
		picture.set('file', new Blob([png], { type: 'image/png' }), 'picture');
		await owner.submit(`${settings}?/picture`, picture);
		await owner.submit(`${settings}?/rename`, { name: 'Fish & <Chips>' });
		const id = bub.db.prepare('SELECT id FROM picture').pluck().get() as string;
		const icon = `/.well-known/bub/icon/${id}`;

		expect((await link.open()).body).not.toMatch(/Fish|<header>/);
		expect((await bub.open(host, icon)).status).toBe(404);

		const saved = await owner.submit(`${settings}?/customization`, { showBranding: 'on' });
		expect(saved.status).toBe(200);
		for (const form of [undefined, { password: 'nope' }]) {
			const { body } = await link.open({ form });
			expect(body).toContain('<strong>Fish &amp; &lt;Chips></strong>');
			expect(body).toContain(`<img src="${icon}" alt="">`);
		}
		expect(await bub.open(host, icon)).toMatchObject({
			status: 200,
			headers: { 'content-type': 'image/png', 'x-robots-tag': 'noindex' }
		});

		// Other organizations' domains don't serve it.
		const other = await bub.createOrganization(owner, 'Other');
		await owner.submit(`/o/${other}/domains`, { hostname: 'other.localhost' });
		await owner.submit(`/o/${other}/settings?/customization`, { showBranding: 'on' });
		expect((await bub.open('other.localhost', icon)).status).toBe(404);

		await owner.submit(`${settings}?/removePicture`);
		expect((await link.open()).body).toContain('<span aria-hidden="true">F</span>');

		await owner.submit(`${settings}?/customization`);
		expect((await link.open()).body).not.toContain('<header>');
		await owner.submit(`${settings}?/rename`, { name: 'Market' });
	});

	test('stays when left empty, and locks everyone out again when changed', async () => {
		const link = await addLink({ password });
		const headers = { cookie: cookieOf(await link.open({ form: { password } })) };

		expect((await link.save({ password: '' })).status).toBe(200);
		expect(await link.open({ headers })).toMatchObject({ status: 302 });

		await link.save({ password: 'other' });
		expect(await link.open({ headers })).toMatchObject({ status: 200 });
		expect(await link.open({ form: { password } })).toMatchObject({ status: 403 });

		await link.save({});
		expect(await link.open()).toMatchObject({ status: 302 });
		expect((await link.save({ password: '' })).body).toContain('Enter a password');
		expect(await link.open()).toMatchObject({ status: 302 });
	});

	test('and its hash are never sent to the pages of bub', async () => {
		const link = await addLink({ password: 'visible-nowhere' });
		const stored = bub.db.prepare('SELECT password FROM link WHERE id = ?').pluck().get(link.id);
		expect(stored).not.toContain('visible-nowhere');
		for (const target of ['/o/market', `/o/market/links/${link.id}`]) {
			const { body } = await owner.get(target);
			expect(body).toContain('hasPassword:true');
			expect(body).not.toContain(stored);
		}
	});
});

describe('a use limit', () => {
	test('ends a link after as many people, leaving out bots and previews', async () => {
		const link = await addLink({ maxUses: '2' });
		await link.open({ userAgent: 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)' });
		await link.open({ method: 'HEAD' });
		await link.open({ headers: { 'sec-purpose': 'prefetch' } });

		expect(await link.open()).toMatchObject({ status: 302 });
		expect(await link.row()).toContain('Used 1 of 2 so far');
		expect(await link.open()).toMatchObject({ status: 302 });
		const over = await link.open();
		expect(over.status).toBe(404);
		expect(over.body).toContain('There is no link here.');
		expect(await link.clicks()).toBe(2);
		expect(await link.row()).toContain('Used up');
	});

	test('holds when several people send the password at once', async () => {
		const link = await addLink({ maxUses: '1', password: 'x' });
		const replies = await Promise.all(
			Array.from({ length: 6 }, () => link.open({ form: { password: 'x' } }))
		);
		expect(replies.filter(({ status }) => status === 302)).toHaveLength(1);
	});

	test("can't be gone around with other methods", async () => {
		const link = await addLink({ maxUses: '1' });
		for (const options of [{ form: { password: 'x' } }, { method: 'PUT' }, { method: 'DELETE' }]) {
			const reply = await link.open(options);
			expect(reply).toMatchObject({ status: 405, headers: { allow: 'GET, HEAD' } });
			expect(reply.headers.location).toBeUndefined();
		}
		expect(await link.open()).toMatchObject({ status: 302 });

		// Not with the cookie either: the form needs the password every time.
		const locked = await addLink({ maxUses: '2', password: 'x' });
		const headers = { cookie: cookieOf(await locked.open({ form: { password: 'x' } })) };
		expect(await locked.open({ form: {}, headers })).toMatchObject({ status: 403 });
		expect(await locked.open({ method: 'PUT', headers })).toMatchObject({ status: 405 });
		expect(await locked.open({ headers })).toMatchObject({ status: 302 });
		expect(await locked.open({ headers })).toMatchObject({ status: 404 });
	});

	test('keeps counting when raised, and starts over once it was off', async () => {
		const link = await addLink({ maxUses: '1' });
		await link.open();
		await link.save({ maxUses: '2' });
		expect(await link.open()).toMatchObject({ status: 302 });
		expect(await link.open()).toMatchObject({ status: 404 });

		await link.save({});
		await link.open();
		await link.save({ maxUses: '1' });
		expect(await link.open()).toMatchObject({ status: 302 });
		expect(await link.open()).toMatchObject({ status: 404 });
	});
});

describe('a period', () => {
	test.each<{ options: Record<string, string>; status: number; state?: string }>([
		{ options: { startsAt: fromNow(5) }, status: 404, state: 'Scheduled' },
		{ options: { startsAt: fromNow(-5) }, status: 302 },
		{ options: { expiresAt: fromNow(5) }, status: 302 },
		{ options: { expiresAt: fromNow(-5) }, status: 404, state: 'Expired' },
		{ options: { startsAt: fromNow(-5), expiresAt: fromNow(5) }, status: 302 },
		{ options: { expiresAt: fromNow(-5), password: 'x' }, status: 404, state: 'Expired' }
	])('of $options answers $status', async ({ options, status, state }) => {
		const link = await addLink(options);
		expect(await link.open()).toMatchObject({ status });
		if (state) expect(await link.row()).toContain(state);
		else expect(await link.row()).not.toMatch(/Scheduled|Expired/);
	});

	test('that is over is told apart from a coming end while archived', async () => {
		const [over, coming] = [
			await addLink({ expiresAt: fromNow(-5) }),
			await addLink({ expiresAt: fromNow(5) })
		];
		for (const { id } of [over, coming]) await owner.submit(`/o/market/links/${id}?/archive`);
		expect(await over.row()).toContain('Stopped working on');
		expect(await coming.row()).toContain('Stops working on');
		expect((await owner.get(`/o/market/links/${over.id}`)).body).not.toContain('Expires ');
	});

	test('starts and ends by itself', async () => {
		const link = await addLink({
			startsAt: new Date(Date.now() + 1000).toISOString(),
			expiresAt: new Date(Date.now() + 3000).toISOString()
		});
		expect(await link.open()).toMatchObject({ status: 404 });
		await expect.poll(async () => (await link.open()).status, { timeout: 2500 }).toBe(302);
		await expect.poll(async () => (await link.open()).status, { timeout: 5000 }).toBe(404);
	});
});

describe('an expiration URL', () => {
	const expiredUrl = 'https://example.com/over';

	test('takes over once the link expired or is used up', async () => {
		const expired = await addLink({ expiresAt: fromNow(-5), expiredUrl, password: 'x' });
		expect(await expired.open()).toMatchObject({
			status: 302,
			headers: { location: expiredUrl, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }
		});
		expect(await expired.clicks()).toBe(0);

		const limited = await addLink({ maxUses: '1', expiredUrl });
		expect((await limited.open()).headers.location).toBe(destination);
		expect((await limited.open()).headers.location).toBe(expiredUrl);
		expect(await limited.clicks()).toBe(1);
	});

	test("isn't used before the start, and goes when nothing ends the link", async () => {
		const link = await addLink({ startsAt: fromNow(5), expiresAt: fromNow(9), expiredUrl });
		expect(await link.open()).toMatchObject({ status: 404 });

		await link.save({ expiredUrl });
		const stored = bub.db.prepare('SELECT expired_url FROM link WHERE id = ?').pluck();
		expect(stored.get(link.id)).toBeNull();
	});
});

test.each<Record<string, string>>([
	{ password: '' },
	{ password: 'x'.repeat(129) },
	{ maxUses: '' },
	{ maxUses: '0' },
	{ maxUses: '-1' },
	{ maxUses: '1.5' },
	{ maxUses: 'many' },
	{ startsAt: '' },
	{ startsAt: 'tomorrow' },
	{ expiresAt: '2026-13-01T00:00:00.000Z' },
	{ expiresAt: '2026-12-01T00:00' },
	{ expiresAt: fromNow(5), expiredUrl: 'javascript:alert(1)' },
	{ maxUses: '5', expiredUrl: 'example.com' },
	{ startsAt: fromNow(6), expiresAt: fromNow(5) }
])("a link can't be created with %o", async (options) => {
	const fields = { destination, domain, path: `/link${++counter}`, ...options };
	const reply = await owner.submit('/o/market/links/new', fields);
	expect(reply.status).toBe(400);
});

test('a link that is deleted while it is saved is not found', async () => {
	const outcomes = [];
	for (let delay = 0; delay <= 60; delay += 5) {
		const link = await addLink({});
		const saving = link.save({ password: 'x' });
		await new Promise((resolve) => setTimeout(resolve, delay));
		bub.db.prepare('DELETE FROM link WHERE id = ?').run(link.id);
		outcomes.push((await saving).status);
	}
	expect(outcomes).toContain(404);
	expect(outcomes.filter((status) => status !== 200 && status !== 404)).toEqual([]);
});

test('links show who created them, until that account is deleted', async () => {
	const id = await bub.invite(owner, 'market', 'editor@example.com', 'editor');
	const editor = await bub.signUp('Editor', id);
	await editor.submit(`/invite/${id}`);
	const link = await addLink({}, editor);
	await link.save({ maxUses: '5' });

	expect(await link.row()).toContain('Created by</span> Editor');
	expect((await owner.get(`/o/market/links/${link.id}`)).body).toMatch(/Created by .*Editor/s);

	const picture = `/avatar/${bub.userId('Editor')}`;
	const { body } = await owner.get('/o/market');
	expect(body).not.toContain('editor@example.com');
	expect(body).not.toContain(picture);
	bub.db
		.prepare(
			'INSERT INTO settings (id, allow_organization_creation, show_gravatars) VALUES (1, 1, 1) ON CONFLICT DO UPDATE SET show_gravatars = 1'
		)
		.run();
	expect((await owner.get('/o/market')).body).toContain(`src="${picture}"`);

	await editor.submit('/account?/delete', { password: PASSWORD });
	expect(bub.hasAccount('editor@example.com')).toBe(false);
	expect(await link.row()).not.toContain('Created by</span>');
	expect(await link.open()).toMatchObject({ status: 302 });
});

test("other sites can't submit bub's own forms", async () => {
	const fields = { name: 'Forged' };
	for (const origin of ['https://evil.example', `http://${host}`, 'null', '']) {
		expect((await owner.submit('/new', fields, { origin })).status, origin).toBe(403);
	}
	const plain = await owner.submit('/new', fields, {
		origin: 'https://evil.example',
		'content-type': 'text/plain'
	});
	expect(plain.status).toBe(403);
	expect((await owner.get('/o/forged')).status).toBe(404);
});
