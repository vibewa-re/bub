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
	expect(await findings(page)).toContainEqual(finding('unreachable'));

	await bub.publish(`_bub.${hostname}`, [recordFor(page)]);
	await bub.pointHere(hostname);
	expect(await verify('owner', page)).toMatchObject({ status: 200 });
	expect(await findings(page)).toContainEqual(finding('ok'));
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
	expect(await findings(page)).toContainEqual(finding('unreachable'));

	await bub.pointHere('visited.example');
	expect(await findings(page)).toContainEqual(finding('ok'));

	// Another bub answers too, but as itself.
	const own = await bub.open('visited.example', '/.well-known/bub');
	const other = await startInstance();
	const foreign = await other.open('visited.example', '/.well-known/bub');
	await other.stop();
	expect(own.headers['x-bub-instance']).toBeTruthy();
	expect(foreign.headers['x-bub-instance']).not.toBe(own.headers['x-bub-instance']);
});

describe('bub detects Cloudflare routing errors', () => {
	test.each([
		{
			hostname: 'cf1014.example',
			probe: { status: 403, body: '<h1>Error 1014</h1><p>CNAME Cross-User Banned</p>' },
			expected: 'cloudflare-1014'
		},
		{
			hostname: 'cf1000.example',
			probe: { status: 403, body: '<h1>Error 1000</h1><p>DNS points to prohibited IP</p>' },
			expected: 'cloudflare-1000'
		},
		{
			hostname: 'cfssl.example',
			probe: { status: 526, body: 'Invalid SSL certificate' },
			expected: 'cloudflare-ssl'
		}
	])('$expected', async ({ hostname, probe, expected }) => {
		const page = await claim('owner', hostname);
		await bub.setCloudflareProbe(hostname, probe);
		expect(await findings(page)).toContainEqual(finding(expected));
	});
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

describe('DOMAIN_TARGET overrides the DNS record shown for short domains', () => {
	test.each([
		{ target: 'cname.bub.example', recordType: 'CNAME' },
		{ target: '203.0.113.10', recordType: 'A' }
	])('$recordType -> $target', async ({ target, recordType }) => {
		const instance = await startInstance({ DOMAIN_TARGET: target });
		try {
			const admin = await instance.signUp('targetadmin');
			await instance.createOrganization(admin, 'targetorg');
			const reply = await admin.submit('/o/targetorg/domains', { hostname: 'go.custom.example' });
			expect(reply.status).toBe(303);
			const body = (await admin.get(reply.location!)).body;
			expect(body).toContain(`Add this ${recordType} record`);
			expect(body).toContain(target);
		} finally {
			await instance.stop();
		}
	});
});

test('Cloudflare for SaaS registers verified domains and removes deleted ones', async () => {
	const instance = await startInstance();
	try {
		const admin = await instance.signUp('cfadmin');
		await instance.createOrganization(admin, 'cforg');

		// Bad token is refused.
		const badToken = await admin.submit('/admin?/cloudflareSaas', {
			zoneId: 'zone123',
			apiToken: 'wrong',
			cnameTarget: ''
		});
		expect(badToken.status).toBe(400);
		expect(badToken.body).toContain('rejected the token');

		// Valid token with empty CNAME target uses the zone's fallback origin.
		const saved = await admin.submit('/admin?/cloudflareSaas', {
			zoneId: 'zone123',
			apiToken: 'cf-secret',
			cnameTarget: ''
		});
		expect(saved.status).toBe(200);

		const created = await admin.submit('/o/cforg/domains', { hostname: 'go.saas.example' });
		expect(created.status).toBe(303);
		const page = created.location!;
		const html = (await admin.get(page)).body;
		expect(html).toContain('fallback.bub.example');
		expect(html).not.toContain('add an A record with the IP address');

		// Unverified domain isn't registered with Cloudflare yet.
		expect((await instance.cloudflareState()).zones).toEqual({});

		// Verifying registers the custom hostname.
		await instance.publish('_bub.go.saas.example', [[`bub-verify=${page.split('/').pop()}`]]);
		expect(await admin.submit(`${page}?/verify`)).toMatchObject({ status: 200 });
		expect((await instance.cloudflareState()).zones).toEqual({
			zone123: { 'zone123-cf-1': 'go.saas.example' }
		});

		// Switching to another zone removes registrations from the old zone and registers them in the new one.
		expect(
			await admin.submit('/admin?/cloudflareSaas', {
				zoneId: 'zone456',
				apiToken: 'cf-secret-2',
				cnameTarget: ''
			})
		).toMatchObject({ status: 200 });
		expect((await instance.cloudflareState()).zones).toEqual({
			zone123: {},
			zone456: { 'zone456-cf-1': 'go.saas.example' }
		});
		expect((await admin.get(page)).body).toContain('fallback2.bub.example');

		// Deleting the domain deletes the custom hostname in the new zone.
		expect(await admin.submit(`${page}?/delete`)).toMatchObject({ status: 303 });
		expect((await instance.cloudflareState()).zones.zone456).toEqual({});
		expect((await instance.cloudflareState()).log).toEqual([
			'POST zone123 go.saas.example',
			'DELETE zone123 zone123-cf-1',
			'POST zone456 go.saas.example',
			'DELETE zone456 zone456-cf-1'
		]);

		// Deleting an organization also removes its domains from Cloudflare.
		const second = await admin.submit('/o/cforg/domains', { hostname: 'go.orgdel.example' });
		const secondPage = second.location!;
		await instance.publish('_bub.go.orgdel.example', [
			[`bub-verify=${secondPage.split('/').pop()}`]
		]);
		expect(await admin.submit(`${secondPage}?/verify`)).toMatchObject({ status: 200 });
		expect(Object.values((await instance.cloudflareState()).zones.zone456)).toContain(
			'go.orgdel.example'
		);

		expect(await admin.submit('/o/cforg/settings?/delete')).toMatchObject({ status: 303 });
		expect((await instance.cloudflareState()).zones.zone456).toEqual({});

		// Updating the CNAME target without re-entering the token keeps the saved token.
		expect(
			await admin.submit('/admin?/cloudflareSaas', {
				zoneId: 'zone456',
				apiToken: '',
				cnameTarget: 'cname.bub.example'
			})
		).toMatchObject({ status: 200 });
		expect((await admin.get('/admin')).body).toContain('cname.bub.example');

		// Turning Cloudflare for SaaS off removes active registrations and clears stored IDs.
		await instance.createOrganization(admin, 'offorg');
		const third = await admin.submit('/o/offorg/domains', { hostname: 'go.off.example' });
		const thirdPage = third.location!;
		await instance.publish('_bub.go.off.example', [[`bub-verify=${thirdPage.split('/').pop()}`]]);
		expect(await admin.submit(`${thirdPage}?/verify`)).toMatchObject({ status: 200 });
		expect(Object.values((await instance.cloudflareState()).zones.zone456)).toContain(
			'go.off.example'
		);

		expect(await admin.submit('/admin?/cloudflareSaasOff')).toMatchObject({ status: 200 });
		expect((await instance.cloudflareState()).zones.zone456).toEqual({});
		expect((await admin.get('/admin')).body).not.toContain('Turn Cloudflare for SaaS off');
		expect(
			instance.db
				.prepare('SELECT cloudflare_hostname_id FROM domain WHERE hostname = ?')
				.pluck()
				.get('go.off.example')
		).toBeNull();

		// Deleting a domain while its Cloudflare registration is in flight cleans up the orphan.
		expect(
			await admin.submit('/admin?/cloudflareSaas', {
				zoneId: 'zone123',
				apiToken: 'cf-secret',
				cnameTarget: ''
			})
		).toMatchObject({ status: 200 });
		await instance.setCloudflareCreateDelay(400);
		const racing = await admin.submit('/o/offorg/domains', { hostname: 'go.race.example' });
		const racingPage = racing.location!;
		await instance.publish('_bub.go.race.example', [[`bub-verify=${racingPage.split('/').pop()}`]]);
		const verifying = admin.submit(`${racingPage}?/verify`);
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(await admin.submit(`${racingPage}?/delete`)).toMatchObject({ status: 303 });
		// Non-JS submit re-renders the domain page after fail(400), which is now 404.
		expect(await verifying).toMatchObject({ status: 404 });
		// Only the earlier verified domain (`go.off.example`) remains registered; `go.race.example` was cleaned up.
		expect((await instance.cloudflareState()).zones.zone123).toEqual({
			'zone123-cf-1': 'go.off.example'
		});
		expect((await instance.cloudflareState()).log.slice(-2)).toEqual([
			'POST zone123 go.race.example',
			'DELETE zone123 zone123-cf-2'
		]);
		await instance.setCloudflareCreateDelay(0);
	} finally {
		await instance.stop();
	}
});
