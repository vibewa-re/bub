/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment,
   @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call,
   @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return
   -- The answers are JSON, and the tests say what shape they expect. */
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { isWholeKey } from '../src/lib/api/keys.ts';
import { shareXConfig } from '../src/lib/api/sharex.ts';
import { emailOf, startInstance, type Instance, type Visitor } from './support/instance.ts';

let bub: Instance;
let owner: Visitor;
let domain: string;
let reader: Api;
let writer: Api;

type Answer = { status: number; body: any; headers: Headers };
type Api = (method: string, path: string, body?: unknown) => Promise<Answer>;

/** A program that uses the API with a key, or without one. */
const program =
	(key?: string): Api =>
	async (method, path, body) => {
		const response = await fetch(`${bub.origin}/api/v1${path}`, {
			method,
			headers: {
				...(key && { authorization: `Bearer ${key}` }),
				...(body !== undefined && { 'content-type': 'application/json' })
			},
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		const text = await response.text();
		return {
			status: response.status,
			body: text ? JSON.parse(text) : null,
			headers: response.headers
		};
	};

/** Creates a key for everything, or one that is limited to scopes such as `links:read`. */
async function createKey(admin: Visitor, slug: string, scopes?: string[], name = 'Test') {
	const reply = await admin.submit(`/o/${slug}/settings/api-keys?/create`, {
		name,
		permissions: scopes ? 'restricted' : 'full',
		...Object.fromEntries(
			(scopes ?? []).map((scope) => [`scope-${scope.split(':')[0]}`, scope.split(':')[1]])
		)
	});
	expect(reply.status).toBe(200);
	const [key] = /bub_[\w-]{32}/.exec(reply.body) ?? [];
	expect(key, 'the page shows the new key').toBeTruthy();
	return key!;
}

async function addDomain(admin: Visitor, slug: string, hostname: string) {
	const reply = await admin.submit(`/o/${slug}/domains`, { hostname });
	expect(reply.status).toBe(303);
	return reply.location!.split('/').at(-1)!;
}

let counter = 0;
const unique = (prefix: string) => `${prefix}-${++counter}`;

const linkRows = () => bub.db.prepare('SELECT * FROM link ORDER BY rowid').all();

beforeAll(async () => {
	bub = await startInstance();
	owner = await bub.signUp('Owner');
	await bub.createOrganization(owner, 'Market');
	domain = await addDomain(owner, 'market', 'go.localhost');
	reader = program(
		await createKey(owner, 'market', [
			'links:read',
			'folders:read',
			'tags:read',
			'domains:read',
			'analytics:read'
		])
	);
	writer = program(await createKey(owner, 'market'));
});
afterAll(() => bub.stop());

describe('an API key', () => {
	test('is needed for everything but the description', async () => {
		for (const stranger of [program(), program('bub_' + 'x'.repeat(32)), program('nonsense')]) {
			const refused = await stranger('GET', '/links');
			expect(refused.status).toBe(401);
			expect(refused.body.error.code).toBe('unauthorized');
		}
		expect((await program()('GET', '/openapi.json')).status).toBe(200);
	});

	test("can't be replaced by the cookies of someone who is logged in", async () => {
		expect((await owner.get('/api/v1/links')).status).toBe(401);
	});

	test('is only shown once, and stored as a hash', async () => {
		const key = await createKey(owner, 'market', undefined, 'Shown once');
		expect((await owner.get('/o/market/settings/api-keys')).body).not.toContain(key);
		expect(JSON.stringify(bub.db.prepare('SELECT * FROM api_key').all())).not.toContain(key);
	});

	test('that only reads changes nothing', async () => {
		const before = linkRows();
		const refused = await reader('POST', '/links', {
			domainId: domain,
			destination: 'https://example.com/'
		});
		expect(refused.status).toBe(403);
		expect(refused.body.error.code).toBe('forbidden');
		expect((await reader('POST', '/folders', { name: 'Refused' })).status).toBe(403);
		expect(linkRows()).toEqual(before);
	});

	test('that is limited to scopes does nothing else', async () => {
		const limited = program(
			await createKey(owner, 'market', ['links:write', 'tags:read'], 'Limited')
		);
		const made = await limited('POST', '/links', {
			domainId: domain,
			destination: 'https://example.com/'
		});
		expect(made.status).toBe(201);
		// Writing includes reading.
		expect((await limited('GET', `/links/${made.body.id}`)).status).toBe(200);
		expect((await limited('GET', '/tags')).status).toBe(200);
		expect((await limited('GET', '/organization')).status).toBe(200);

		const before = [linkRows(), bub.db.prepare('SELECT * FROM tag').all()];
		for (const [method, path, body] of [
			['POST', '/tags', { name: 'Refused', color: 'red' }],
			['GET', '/folders'],
			['GET', '/domains'],
			['POST', '/domains', { hostname: 'refused.example' }],
			['GET', '/analytics']
		] as [string, string, unknown?][]) {
			const refused = await limited(method, path, body);
			expect(refused.status, path).toBe(403);
			expect(refused.body.error.code).toBe('forbidden');
		}
		expect([linkRows(), bub.db.prepare('SELECT * FROM tag').all()]).toEqual(before);

		const page = await owner.get('/o/market/settings/api-keys');
		expect(page.body).toContain('Links: read and write · Tags: read');
		expect(page.body).toContain('by Owner');
		const nothing = await owner.submit('/o/market/settings/api-keys?/create', {
			name: 'Nothing',
			permissions: 'restricted'
		});
		expect(nothing.status).toBe(400);
	});

	test('stops working once it is revoked', async () => {
		const key = await createKey(owner, 'market', undefined, 'Doomed');
		expect((await program(key)('GET', '/organization')).status).toBe(200);
		const { id } = bub.db
			.prepare<[], { id: string }>("SELECT id FROM api_key WHERE name = 'Doomed'")
			.get()!;

		await owner.submit('/o/market/settings/api-keys?/revoke', { id });
		expect((await program(key)('GET', '/organization')).status).toBe(401);
	});

	test('only reaches its own organization', async () => {
		const other = await bub.signUp('Other');
		await bub.createOrganization(other, 'Elsewhere');
		const theirDomain = await addDomain(other, 'elsewhere', 'other.localhost');
		const stranger = program(await createKey(other, 'elsewhere'));
		const { body: link } = await writer('POST', '/links', {
			domainId: domain,
			destination: 'https://example.com/'
		});
		const before = linkRows();

		expect((await stranger('GET', '/organization')).body.slug).toBe('elsewhere');
		expect((await stranger('GET', '/links')).body.data).toEqual([]);
		expect((await stranger('GET', `/links/${link.id}`)).status).toBe(404);
		expect((await stranger('PATCH', `/links/${link.id}`, { archived: true })).status).toBe(404);
		expect((await stranger('DELETE', `/links/${link.id}`)).status).toBe(404);
		expect((await stranger('GET', `/analytics?linkId=${link.id}`)).status).toBe(404);
		// Neither as the domain of a link nor as that of an alias.
		for (const body of [
			{ domainId: domain, destination: 'https://evil.example/' },
			{
				domainId: theirDomain,
				destination: 'https://evil.example/',
				aliases: [{ domainId: domain, path: 'evil' }]
			}
		]) {
			expect((await stranger('POST', '/links', body)).status).toBe(400);
		}
		expect(linkRows()).toEqual(before);
	});

	test('is only managed by admins', async () => {
		const editor = await bub.signUp('Editor');
		const invitation = await bub.invite(owner, 'market', emailOf('Editor'), 'editor');
		expect((await editor.submit(`/invite/${invitation}`)).status).toBe(303);
		const before = bub.db.prepare('SELECT * FROM api_key').all();

		expect((await editor.get('/o/market/settings/api-keys')).status).toBe(403);
		const created = await editor.submit('/o/market/settings/api-keys?/create', {
			name: 'Sneaky',
			permissions: 'full'
		});
		expect(created.status).toBe(403);
		expect(bub.db.prepare('SELECT * FROM api_key').all()).toEqual(before);
	});
});

describe('the config for ShareX', () => {
	test('is offered with new keys that can change links', async () => {
		const create = (fields: Record<string, string>) =>
			owner.submit('/o/market/settings/api-keys?/create', { name: 'ShareX', ...fields });
		const offer = 'Use it with ShareX';

		expect((await create({ permissions: 'full' })).body).toContain(offer);
		const limited = { permissions: 'restricted' };
		expect((await create({ ...limited, 'scope-links': 'write' })).body).toContain(offer);
		expect((await create({ ...limited, 'scope-links': 'read' })).body).not.toContain(offer);
		expect((await owner.get('/o/market/settings/api-keys')).body).not.toContain(offer);

		const homeless = await bub.signUp('Homeless');
		await bub.createOrganization(homeless, 'Homeless');
		const reply = await homeless.submit('/o/homeless/settings/api-keys?/create', {
			name: 'ShareX',
			permissions: 'full'
		});
		expect(reply.body).toContain('Copy your new key now');
		expect(reply.body).not.toContain(offer);
	});

	test('is only made with the whole key that it is for', async () => {
		const key = await createKey(owner, 'market', ['links:write']);
		const prefix = key.slice(0, 8);
		expect(isWholeKey(key, prefix)).toBe(true);
		expect(isWholeKey(prefix, prefix)).toBe(false);
		expect(isWholeKey(`${key}x`, prefix)).toBe(false);
		expect(isWholeKey('bub_' + '!'.repeat(32), 'bub_')).toBe(false);
		expect(isWholeKey(key, 'bub_!!!!')).toBe(false);
	});

	test('shortens addresses the way ShareX sends them', async () => {
		const key = await createKey(owner, 'market', ['links:write']);
		const { body: folder } = await writer('POST', '/folders', { name: unique('Shots') });
		const { body: tag } = await writer('POST', '/tags', { name: unique('shot'), color: 'teal' });

		for (const [folderId, tagIds] of [
			[folder.id, [tag.id]],
			[null, []]
		] as [string | null, string[]][]) {
			const config = JSON.parse(
				shareXConfig({
					origin: bub.origin,
					key,
					domain: { id: domain, hostname: 'go.localhost' },
					folderId,
					tagIds
				})
			);
			const destination = 'https://example.com/a?q="quoted"&b=\\';
			const response = await fetch(config.RequestURL, {
				method: config.RequestMethod,
				headers: { ...config.Headers, 'content-type': 'application/json' },
				body: config.Data.replace('{input}', () => JSON.stringify(destination).slice(1, -1))
			});
			expect(response.status).toBe(201);
			const link: any = await response.json();
			expect(link.url).toContain('go.localhost');
			expect(link).toMatchObject({ domainId: domain, folderId, tagIds });
			expect(link.destination).toContain('example.com/a?q=');
		}
		// Other tests expect to know every folder and tag there is.
		expect((await writer('DELETE', `/folders/${folder.id}`)).status).toBe(204);
		expect((await writer('DELETE', `/tags/${tag.id}`)).status).toBe(204);
	});
});

describe('links', () => {
	test('are created, found and opened', async () => {
		const path = unique('made');
		const created = await writer('POST', '/links', {
			domainId: domain,
			path,
			destination: 'https://example.com/menu'
		});
		expect(created.status).toBe(201);
		expect(created.body).toMatchObject({
			url: `http://go.localhost:${new URL(bub.origin).port}/${path}`,
			domainId: domain,
			path,
			aliases: [],
			destination: 'https://example.com/menu',
			indexable: false,
			hasPassword: false,
			maxUses: null,
			archived: false,
			state: 'active',
			folderId: null,
			tagIds: [],
			clicks: 0
		});

		expect((await reader('GET', `/links/${created.body.id}`)).body).toEqual(created.body);
		expect((await reader('GET', `/links?search=${path}`)).body.data).toEqual([created.body]);
		expect(await bub.open('go.localhost', `/${path}`)).toMatchObject({
			status: 302,
			headers: { location: 'https://example.com/menu' }
		});
	});

	test('get a random path when none is given', async () => {
		const { body } = await writer('POST', '/links', {
			domainId: domain,
			destination: 'https://example.com/'
		});
		expect(body.path).toMatch(/^[a-z2-9]{6}$/);
	});

	test('say what is wrong with a request', async () => {
		const before = linkRows();
		const path = unique('taken');
		await writer('POST', '/links', { domainId: domain, path, destination: 'https://example.com/' });
		const made = linkRows().length;
		expect(made).toBe(before.length + 1);

		const taken = await writer('POST', '/links', {
			domainId: domain,
			path,
			destination: 'https://example.com/'
		});
		expect(taken.status).toBe(409);
		expect(taken.body.error.code).toBe('conflict');

		const typo = await writer('POST', '/links', {
			domainId: domain,
			destinaton: 'https://example.com/'
		});
		expect(typo.status).toBe(400);
		expect(typo.body.error.code).toBe('invalid_request');
		expect(typo.body.error.issues.map(({ path }: { path: string }) => path)).toContain(
			'destination'
		);

		for (const body of [
			{ domainId: domain, destination: 'javascript:alert(1)' },
			{ domainId: 'nothing', destination: 'https://example.com/' },
			{ domainId: domain, destination: 'https://example.com/', maxUses: 0 },
			{ domainId: domain, destination: 'https://example.com/', tagIds: ['nothing'] }
		]) {
			expect((await writer('POST', '/links', body)).status, JSON.stringify(body)).toBe(400);
		}
		const noJson = await fetch(`${bub.origin}/api/v1/links`, {
			method: 'POST',
			headers: { authorization: 'Bearer nonsense' },
			body: 'destination=x'
		});
		expect(noJson.status).toBe(401);

		expect((await reader('GET', '/links?limit=0')).status).toBe(400);
		expect((await reader('GET', '/links?cursor=nonsense')).status).toBe(400);
		expect((await reader('GET', '/links?unknown=1')).status).toBe(400);
		expect((await reader('GET', '/nothing')).status).toBe(404);
		const wrongMethod = await reader('PUT', '/links');
		expect(wrongMethod.status).toBe(405);
		expect(wrongMethod.headers.get('allow')).toBe('GET, POST');
		expect(linkRows().length).toBe(made);
	});

	test('keep what a change leaves out', async () => {
		const path = unique('kept');
		const { body: link } = await writer('POST', '/links', {
			domainId: domain,
			path,
			destination: 'https://example.com/old',
			aliases: [{ path: `${path}-alias` }],
			password: 'open sesame',
			maxUses: 5,
			expiresAt: '2999-01-01T00:00:00+01:00',
			expiredUrl: 'https://example.com/over'
		});
		expect(link).toMatchObject({
			hasPassword: true,
			maxUses: 5,
			expiresAt: '2998-12-31T23:00:00.000Z',
			expiredUrl: 'https://example.com/over'
		});
		const { password } = bub.db
			.prepare<[string], { password: string }>('SELECT password FROM link WHERE id = ?')
			.get(link.id)!;

		const changed = await writer('PATCH', `/links/${link.id}`, {
			destination: 'https://example.com/new'
		});
		expect(changed.status).toBe(200);
		expect(changed.body).toEqual({ ...link, destination: 'https://example.com/new' });
		expect(
			bub.db.prepare('SELECT password FROM link WHERE id = ?').pluck().get(link.id),
			'the password stays'
		).toBe(password);

		const opened = await writer('PATCH', `/links/${link.id}`, { password: null, aliases: [] });
		expect(opened.body).toMatchObject({ hasPassword: false, aliases: [] });
		expect((await bub.open('go.localhost', `/${path}-alias`)).status).toBe(404);
		expect((await bub.open('go.localhost', `/${path}`)).status).toBe(302);
	});

	test('are archived and deleted', async () => {
		const path = unique('gone');
		const { body: link } = await writer('POST', '/links', {
			domainId: domain,
			path,
			destination: 'https://example.com/'
		});

		const archived = await writer('PATCH', `/links/${link.id}`, { archived: true });
		expect(archived.body).toMatchObject({ archived: true, state: 'archived', path });
		expect((await bub.open('go.localhost', `/${path}`)).status).toBe(404);

		const back = await writer('PATCH', `/links/${link.id}`, { archived: false });
		expect(back.body).toEqual(link);

		const deleted = await writer('DELETE', `/links/${link.id}`);
		expect(deleted).toMatchObject({ status: 204, body: null });
		expect((await reader('GET', `/links/${link.id}`)).status).toBe(404);
		expect((await writer('DELETE', `/links/${link.id}`)).status).toBe(404);
	});

	test('come in pages, each link once, newest first', async () => {
		const made: string[] = [];
		for (let index = 0; index < 5; index++) {
			const { body } = await writer('POST', '/links', {
				domainId: domain,
				path: unique('paged'),
				destination: 'https://example.com/paged'
			});
			made.unshift(body.id);
		}

		const seen: string[] = [];
		let cursor: string | null = null;
		do {
			const { body }: Answer = await reader(
				'GET',
				`/links?search=${encodeURIComponent('example.com/paged')}&limit=2${cursor ? `&cursor=${cursor}` : ''}`
			);
			expect(body.data.length).toBeLessThanOrEqual(2);
			seen.push(...body.data.map(({ id }: { id: string }) => id));
			cursor = body.nextCursor;
		} while (cursor);
		expect(seen).toEqual(made);
	});
});

describe('folders and tags', () => {
	test('are created, changed, put on links and deleted', async () => {
		const folder = await writer('POST', '/folders', { name: ' Campaigns ' });
		expect(folder).toMatchObject({ status: 201, body: { name: 'Campaigns' } });
		const tag = await writer('POST', '/tags', { name: 'Seasonal', color: 'teal' });
		expect(tag).toMatchObject({ status: 201, body: { name: 'Seasonal', color: 'teal' } });
		const other = await writer('POST', '/tags', { name: 'Other', color: 'red' });

		expect((await writer('POST', '/folders', { name: 'campaigns' })).status).toBe(409);
		expect((await writer('POST', '/tags', { name: 'SEASONAL', color: 'red' })).status).toBe(409);
		expect((await writer('POST', '/tags', { name: 'Odd', color: 'beige' })).status).toBe(400);
		expect((await writer('PATCH', `/tags/${other.body.id}`, { name: 'seasonal' })).status).toBe(
			409
		);

		const { body: link } = await writer('POST', '/links', {
			domainId: domain,
			path: unique('sorted'),
			destination: 'https://example.com/',
			folderId: folder.body.id,
			tagIds: [tag.body.id, other.body.id]
		});
		expect(link.folderId).toBe(folder.body.id);
		expect(link.tagIds.sort()).toEqual([tag.body.id, other.body.id].sort());

		const ids = async (query: string) =>
			(await reader('GET', `/links?${query}`)).body.data.map(({ id }: { id: string }) => id);
		expect(await ids(`folderId=${folder.body.id}`)).toEqual([link.id]);
		expect(await ids(`tagIds=${tag.body.id},${other.body.id}`)).toEqual([link.id]);
		expect(await ids('folderId=none')).not.toContain(link.id);

		expect((await writer('PATCH', `/folders/${folder.body.id}`, { name: 'Ads' })).body).toEqual({
			id: folder.body.id,
			name: 'Ads'
		});
		expect((await writer('PATCH', `/tags/${tag.body.id}`, { color: 'pink' })).body).toEqual({
			id: tag.body.id,
			name: 'Seasonal',
			color: 'pink'
		});
		expect((await reader('GET', '/folders')).body.data).toEqual([
			{ id: folder.body.id, name: 'Ads' }
		]);
		expect((await reader('GET', '/tags')).body.data).toEqual([
			{ id: other.body.id, name: 'Other', color: 'red' },
			{ id: tag.body.id, name: 'Seasonal', color: 'pink' }
		]);

		expect((await writer('DELETE', `/folders/${folder.body.id}`)).status).toBe(204);
		expect((await writer('DELETE', `/tags/${tag.body.id}`)).status).toBe(204);
		expect((await writer('DELETE', `/tags/${tag.body.id}`)).status).toBe(404);
		expect((await reader('GET', `/links/${link.id}`)).body).toMatchObject({
			folderId: null,
			tagIds: [other.body.id]
		});
	});
});

test('domains are added, verified and deleted', async () => {
	const added = await writer('POST', '/domains', { hostname: 'Claimed.Example' });
	expect(added).toMatchObject({
		status: 201,
		body: { hostname: 'claimed.example', verified: false, mirrorOf: null }
	});
	const { id, verificationRecord } = added.body;
	expect(verificationRecord).toEqual({ name: '_bub.claimed.example', value: `bub-verify=${id}` });

	expect((await reader('GET', '/domains')).body.data).toMatchObject([
		{ id, hostname: 'claimed.example', verified: false },
		{ id: domain, hostname: 'go.localhost', verified: true, verificationRecord: null }
	]);
	expect((await writer('POST', '/domains', { hostname: 'claimed.example' })).status).toBe(409);
	expect((await writer('POST', '/domains', { hostname: 'not a domain' })).status).toBe(400);
	const unusable = await writer('POST', '/links', {
		domainId: id,
		destination: 'https://example.com/'
	});
	expect(unusable.status).toBe(400);

	const early = await writer('POST', `/domains/${id}/verify`);
	expect(early.status).toBe(409);
	await bub.publish(verificationRecord.name, [[verificationRecord.value]]);
	expect(await writer('POST', `/domains/${id}/verify`)).toMatchObject({
		status: 200,
		body: { id, verified: true, verificationRecord: null }
	});

	const { body: link } = await writer('POST', '/links', {
		domainId: id,
		path: 'menu',
		destination: 'https://example.com/'
	});
	expect((await bub.open('claimed.example', '/menu')).status).toBe(302);

	expect((await writer('DELETE', `/domains/${id}`)).status).toBe(204);
	expect((await reader('GET', `/domains/${id}`)).status).toBe(404);
	expect((await reader('GET', `/links/${link.id}`)).status).toBe(404);
});

test('the analytics count the clicks on a link', async () => {
	const { body: link } = await writer('POST', '/links', {
		domainId: domain,
		path: unique('counted'),
		destination: 'https://example.com/'
	});
	bub.addClicks(link.id, [
		{ at: Date.now(), browser: 'Firefox', country: 'DE' },
		{ at: Date.now(), browser: 'Firefox', country: 'FR' },
		{ at: Date.now(), browser: 'Chrome', country: 'DE' },
		{ at: Date.now(), bot: true }
	]);

	const { status, body } = await reader('GET', `/analytics?period=7d&linkId=${link.id}`);
	expect(status).toBe(200);
	expect(body).toMatchObject({ period: '7d', unit: 'day', total: 3, bots: 1, links: null });
	expect(body.points).toHaveLength(7);
	expect(body.breakdowns.browser.rows).toEqual([
		{ value: 'Firefox', clicks: 2 },
		{ value: 'Chrome', clicks: 1 }
	]);

	const narrowed = await reader('GET', `/analytics?linkId=${link.id}&country=DE&browser=Firefox`);
	expect(narrowed.body).toMatchObject({ period: '30d', total: 1 });
	expect((await reader('GET', `/links/${link.id}`)).body.clicks).toBe(3);

	const few = await reader('GET', `/analytics?period=6h&linkId=${link.id}`);
	expect(few.body).toMatchObject({ period: '6h', unit: 'hour', total: 3 });
	expect(few.body.points).toHaveLength(6);

	const all = await reader('GET', '/analytics?period=24h');
	expect(all.body.links.rows).toContainEqual({ value: link.id, clicks: 3 });
});

test('the analytics can count chosen days', async () => {
	const { body: link } = await writer('POST', '/links', {
		domainId: domain,
		path: unique('days'),
		destination: 'https://example.com/'
	});
	const ago = (days: number) => Date.now() - days * 86_400_000;
	const day = (days: number) => new Date(ago(days)).toISOString().slice(0, 10);
	bub.addClicks(link.id, [{ at: ago(2) }, { at: ago(3) }, { at: ago(3) }, { at: ago(4) }]);
	const count = (query: string) => reader('GET', `/analytics?linkId=${link.id}&${query}`);

	const { status, body } = await count(`from=${day(3)}&to=${day(2)}`);
	expect(status).toBe(200);
	expect(body).toMatchObject({
		period: 'custom',
		from: day(3),
		to: day(2),
		unit: 'day',
		total: 3
	});
	expect(body.points.map(({ clicks }: { clicks: number }) => clicks)).toEqual([2, 1]);
	// The answer names the days of the other periods too, and only those that were counted.
	expect((await count('period=7d')).body).toMatchObject({ from: day(6), to: day(0) });
	expect((await count(`from=${day(3)}&to=9999-12-31`)).body).toMatchObject({ to: day(0) });

	for (const query of [
		`from=${day(3)}`,
		`to=${day(3)}`,
		`from=${day(2)}&to=${day(3)}`,
		`from=${day(3)}&to=${day(2)}&period=7d`,
		`from=2026-02-31&to=${day(2)}`,
		'from=9999-01-01&to=9999-01-02'
	]) {
		expect(await count(query), query).toMatchObject({
			status: 400,
			body: { error: { code: 'invalid_request' } }
		});
	}
});

describe('the description', () => {
	test('covers every operation, and is what the command prints', async () => {
		const { body } = await program()('GET', '/openapi.json');
		expect(body.openapi).toBe('3.1.0');
		expect(body.servers).toEqual([{ url: `${bub.origin}/api/v1` }]);
		expect(body.paths['/links/{linkId}'].patch).toMatchObject({
			operationId: 'updateLink',
			requestBody: {
				content: { 'application/json': { schema: { $ref: '#/components/schemas/UpdateLink' } } }
			}
		});
		// Every reference leads somewhere.
		for (const [, name] of JSON.stringify(body).matchAll(/"#\/components\/schemas\/(\w+)"/g)) {
			expect(body.components.schemas, name).toHaveProperty(name);
		}

		const printed = execFileSync(process.execPath, ['src/lib/api/print.ts'], {
			env: { ...process.env, ORIGIN: bub.origin },
			encoding: 'utf8'
		});
		expect(JSON.parse(printed)).toEqual(body);
	});
});
