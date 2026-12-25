import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startInstance, type Instance, type Visitor } from './support/instance.ts';

let bub: Instance;
const people = {} as Record<'owner' | 'squatter', Visitor>;

beforeAll(async () => {
	bub = await startInstance();
	for (const name of ['owner', 'squatter'] as const) {
		people[name] = await bub.signUp(name);
		await bub.createOrganization(people[name], name);
	}
});
afterAll(() => bub.stop());

/** Adds a domain to someone's organization and returns the address of its page. */
async function claim(name: keyof typeof people, hostname: string): Promise<string> {
	const reply = await people[name].submit(`/o/${name}/domains`, { hostname });
	expect(reply.status, `${name} claiming ${hostname}`).toBe(303);
	return reply.location!;
}

const verify = (name: keyof typeof people, page: string) => people[name].submit(`${page}?/verify`);

const recordFor = (page: string) => [`bub-verify=${page.split('/').pop()}`];

/** Tries to put a link on a domain and tells whether that worked. */
async function addLink(page: string): Promise<boolean> {
	const domain = page.split('/').pop()!;
	await people.owner.submit('/o/owner/links/new', {
		domain,
		destination: 'https://example.com/',
		path: '/'
	});
	return bub.db.prepare('SELECT 1 FROM link WHERE domain_id = ?').get(domain) !== undefined;
}

test('a domain works only once its record is found', async () => {
	const page = await claim('owner', 'new.example');
	const [value] = recordFor(page);
	const shown = (await people.owner.get(page)).body;
	expect(shown).toContain('_bub.new.example');
	expect(shown).toContain(value);

	const refused = async (reason: string) => {
		const reply = await verify('owner', page);
		expect(reply.status).toBe(400);
		expect(reply.body).toContain(reason);
		expect(await addLink(page)).toBe(false);
	};
	await refused('There is no TXT record');
	await bub.publish('_bub.new.example', 'ESERVFAIL');
	await refused('failed (ESERVFAIL)');
	await bub.publish('_bub.new.example', [['bub-verify='], [`${value}0`]]);
	await refused('has a different value');
	await bub.publish('new.example', [[value]]);
	await refused('has a different value');

	await bub.publish('_bub.new.example', [['v=spf1 -all'], [value.slice(0, 20), value.slice(20)]]);
	expect(await verify('owner', page)).toMatchObject({ status: 200 });
	expect(await addLink(page)).toBe(true);
	expect(await bub.open('new.example', '/')).toMatchObject({ status: 302 });
	expect((await people.owner.get(page)).body).toContain(value);
});

test.each([
	{ known: 'nothing', hostname: 'go.late.example', address: null },
	// Nothing listens there, like an IPv6 address on a server without IPv6.
	{ known: 'an address that fails', hostname: 'go.moved.example', address: '::1' }
])('new records count even if the resolver only knows $known', async ({ hostname, address }) => {
	const page = await claim('owner', hostname);
	await bub.setDns('ns', hostname.replace('go.', ''), ['ns1.dns.example']);
	await bub.setOutdated(hostname, address);
	await bub.setOutdated(`_bub.${hostname}`, null);
	expect(await verify('owner', page)).toMatchObject({ status: 400 });
	expect(await findings(page)).toContainEqual(finding(false));

	await bub.publish(`_bub.${hostname}`, [recordFor(page)]);
	await bub.pointHere(hostname);
	expect(await verify('owner', page)).toMatchObject({ status: 200 });
	expect(await findings(page)).toContainEqual(finding(true));
});

/** What bub finds out about a domain. It arrives after the page itself, on lines of its own. */
async function findings(page: string): Promise<unknown[]> {
	const { body } = await people.owner.get(`${page}/__data.json`);
	const lines = body.trim().split('\n').slice(1);
	return lines.map((line): unknown => JSON.parse(line));
}

const finding = (value: unknown) => expect.objectContaining({ data: [value] }) as unknown;

test('bub tells whether a domain leads to it', async () => {
	const page = await claim('owner', 'visited.example');
	expect(await findings(page)).toContainEqual(finding(false));

	await bub.pointHere('visited.example');
	expect(await findings(page)).toContainEqual(finding(true));

	// Another bub answers too, but as itself.
	const own = await bub.open('visited.example', '/.well-known/bub');
	const other = await startInstance();
	const foreign = await other.open('visited.example', '/.well-known/bub');
	await other.stop();
	expect(own.headers['x-bub-instance']).toBeTruthy();
	expect(foreign.headers['x-bub-instance']).not.toBe(own.headers['x-bub-instance']);
});

describe('bub recognizes Cloudflare', () => {
	const cloudflare = ['kay.ns.cloudflare.com', 'robert.ns.cloudflare.com'];

	test.each<{ hostname: string; ns: Record<string, string[]>; zone: string | null }>([
		{ hostname: 'direct.example', ns: { 'direct.example': cloudflare }, zone: 'direct.example' },
		{ hostname: 'go.eu.above.example', ns: { 'above.example': cloudflare }, zone: 'above.example' },
		{ hostname: 'go.other.example', ns: { 'other.example': ['ns1.dns.example'] }, zone: null },
		{
			hostname: 'go.delegated.example',
			ns: { 'go.delegated.example': ['ns1.dns.example'], 'delegated.example': cloudflare },
			zone: null
		},
		{ hostname: 'go.unknown.example', ns: {}, zone: null }
	])('$hostname: $zone', async ({ hostname, ns, zone }) => {
		for (const [name, servers] of Object.entries(ns)) await bub.setDns('ns', name, servers);
		expect(await findings(await claim('owner', hostname))).toContainEqual(finding(zone));
	});

	test('by its own nameservers, not those an alias points to', async () => {
		await bub.setDns('cname', 'go.aliased.example', ['bub.example']);
		await bub.setDns('ns', 'go.aliased.example', cloudflare);
		await bub.setDns('ns', 'aliased.example', ['ns1.dns.example']);
		expect(await findings(await claim('owner', 'go.aliased.example'))).toContainEqual(
			finding(null)
		);
	});
});

test("an unverified domain doesn't show its 404 page", async () => {
	const page = await claim('squatter', 'bank.example');
	await people.squatter.submit(`${page}?/save`, { mode: 'html', html: 'Log in to your bank' });
	expect((await bub.open('bank.example', '/')).body).toContain('There is no link here.');
});

test('only verified domains and bub itself may have a certificate', async () => {
	const ask = async (domain: string) =>
		(await bub.open('bub:3000', `/.well-known/bub/certificate?domain=${domain}`)).status;

	const page = await claim('owner', 'secure.example');
	expect(await ask('secure.example')).toBe(404);
	await bub.publish('_bub.secure.example', [recordFor(page)]);
	await verify('owner', page);
	expect(await ask('secure.example')).toBe(200);

	expect(await ask('localhost')).toBe(200);
	expect(await ask('stranger.example')).toBe(404);
	expect(await ask('')).toBe(404);
});

describe('a domain claimed by several organizations', () => {
	test('goes to the one its owner chose', async () => {
		const squatted = await claim('squatter', 'shop.example');
		const owned = await claim('owner', 'shop.example');
		await bub.publish('_bub.shop.example', [recordFor(owned)]);

		expect(await verify('squatter', squatted)).toMatchObject({ status: 400 });
		expect(await verify('owner', owned)).toMatchObject({ status: 200 });
		expect(await addLink(owned)).toBe(true);
		expect(await bub.open('shop.example', '/')).toMatchObject({ status: 302 });
	});

	test("can't change hands while it is in use", async () => {
		const early = await claim('squatter', 'busy.example');
		const owned = await claim('owner', 'busy.example');
		await bub.publish('_bub.busy.example', [recordFor(owned), recordFor(early)]);
		expect(await verify('owner', owned)).toMatchObject({ status: 200 });

		expect(await verify('squatter', early)).toMatchObject({ status: 400 });
		await people.squatter.submit(`${early}?/delete`);
		expect(
			await people.squatter.submit('/o/squatter/domains', { hostname: 'busy.example' })
		).toMatchObject({ status: 400 });

		await people.owner.submit(`${owned}?/delete`);
		const later = await claim('squatter', 'busy.example');
		await bub.publish('_bub.busy.example', [recordFor(later)]);
		expect(await verify('squatter', later)).toMatchObject({ status: 200 });
	});
});

test('a domain can be added once per organization', async () => {
	await claim('owner', 'twice.example');
	expect(
		await people.owner.submit('/o/owner/domains', { hostname: 'twice.example' })
	).toMatchObject({ status: 400 });
});
