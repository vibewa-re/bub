import { afterAll, beforeAll, expect, test } from 'vitest';
import { emailOf, startInstance, type Instance, type Visitor } from './support/instance.ts';

let bub: Instance;
let owner: Visitor;

beforeAll(async () => {
	bub = await startInstance();
	owner = await bub.signUp('Owner');
});
afterAll(() => bub.stop());

/** Adds a domain with a link at /menu, visited once. */
async function addVisitedLink(slug: string, hostname: string) {
	const added = await owner.submit(`/o/${slug}/domains`, { hostname });
	const created = await owner.submit(`/o/${slug}/links/new`, {
		domain: added.location!.split('/').pop()!,
		destination: `https://example.com/${slug}`,
		path: '/menu'
	});
	expect(created.status).toBe(303);
	expect((await bub.open(hostname, '/menu')).status).toBe(302);
}

test('a renamed organization keeps its address', async () => {
	const slug = await bub.createOrganization(owner, 'Wintr Market');

	const renamed = await owner.submit(`/o/${slug}/settings?/rename`, { name: '  Winter & Market ' });
	expect(renamed.status).toBe(200);
	expect(renamed.body).toContain('value="Winter &amp; Market"');
	expect((await owner.get(`/o/${slug}`)).status).toBe(200);
	expect((await owner.get('/o')).body).toContain('Winter &amp; Market');

	const blank = await owner.submit(`/o/${slug}/settings?/rename`, { name: '   ' });
	expect(blank.status).toBe(400);
	expect(blank.body).toContain('Enter a name.');
	expect((await owner.get('/o')).body).toContain('Winter &amp; Market');
});

test('a deleted organization takes everything with it, and nothing else', async () => {
	const kept = await bub.createOrganization(owner, 'Kept');
	await addVisitedLink(kept, 'kept.localhost');
	await bub.invite(owner, kept, emailOf('Later'));
	const tables = ['organization', 'member', 'invitation', 'domain', 'link', 'link_path', 'picture'];
	const contents = () =>
		tables.map((table) => bub.db.prepare(`SELECT * FROM "${table}" ORDER BY 1, 2`).all());
	const counted = () =>
		bub.inCounts(
			'SELECT organization_id, sum(clicks)::INTEGER AS clicks FROM click_count GROUP BY 1'
		);
	const before = contents();
	const countedBefore = await counted();
	expect(countedBefore).toHaveLength(1);

	const doomed = await bub.createOrganization(owner, 'Doomed');
	await addVisitedLink(doomed, 'doomed.localhost');
	const icon = new FormData();
	icon.set('file', new Blob([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1')]), 'icon.png');
	expect((await owner.submit(`/o/${doomed}/settings?/picture`, icon)).status).toBe(200);
	const member = await bub.signUp('Member');
	const joined = await bub.invite(owner, doomed, emailOf('Member'));
	expect((await member.submit(`/invite/${joined}`)).status).toBe(303);
	const pending = await bub.invite(owner, doomed, emailOf('Guest'));

	expect(await owner.submit(`/o/${doomed}/settings?/delete`)).toMatchObject({
		status: 303,
		location: '/o'
	});

	expect(contents()).toEqual(before);
	expect(await counted()).toEqual(countedBefore);
	expect((await bub.open('doomed.localhost', '/menu')).status).toBe(404);
	expect((await bub.open('kept.localhost', '/menu')).status).toBe(302);
	for (const person of [owner, member]) {
		expect((await person.get(`/o/${doomed}`)).status).toBe(404);
		expect((await person.get('/o')).status).toBe(200);
	}
	expect((await member.get(`/invite/${pending}`)).status).toBe(404);
});

test('the domain of a deleted organization can be used by another', async () => {
	const first = await bub.createOrganization(owner, 'First');
	await addVisitedLink(first, 'moving.localhost');
	await owner.submit(`/o/${first}/settings?/delete`);

	const second = await bub.createOrganization(owner, 'Second');
	await addVisitedLink(second, 'moving.localhost');
	expect((await bub.open('moving.localhost', '/menu')).headers.location).toBe(
		`https://example.com/${second}`
	);
});

test('domains and members are split into pages', async () => {
	const slug = await bub.createOrganization(owner, 'Crowded');
	const id = bub.db
		.prepare('SELECT id FROM organization WHERE slug = ?')
		.pluck()
		.get(slug) as string;
	const addDomain = bub.db.prepare(
		'INSERT INTO domain (id, organization_id, hostname) VALUES (?, ?, ?)'
	);
	const addUser = bub.db.prepare('INSERT INTO user (id, name, email) VALUES (?, ?, ?)');
	const addMember = bub.db.prepare(
		"INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (?, ?, ?, 'viewer', 0)"
	);
	bub.db.transaction(() => {
		for (let index = 10; index < 40; index++) {
			const crowd = `crowd${index}`;
			addDomain.run(crowd, id, `${crowd}.example`);
			addUser.run(crowd, 'Same name', `${crowd}@example.com`);
			addMember.run(crowd, id, crowd);
		}
	})();

	const found = async (target: string, pattern: RegExp) => {
		const { body } = await owner.get(`/o/${slug}/${target}`);
		return [...new Set(body.match(pattern))];
	};
	for (const [target, pattern] of [
		['domains', /crowd\d+\.example\b/g],
		['settings/members', /crowd\d+@example\.com/g]
	] as const) {
		const first = await found(target, pattern);
		const second = await found(`${target}?page=2`, pattern);
		expect(first.length, target).toBeLessThanOrEqual(25);
		expect([...first, ...second], target).toHaveLength(30);
		expect(new Set([...first, ...second]).size, target).toBe(30);
	}
});

test('an organization can get another slug, but not one that is taken', async () => {
	const slug = await bub.createOrganization(owner, 'Mover');
	const taken = await bub.createOrganization(owner, 'Settled');
	await addVisitedLink(slug, 'mover.localhost');
	const move = (from: string, to: string) =>
		owner.submit(`/o/${from}/settings?/slug`, { slug: to });

	const refused = await move(slug, taken);
	expect(refused.status).toBe(400);
	expect(refused.body).toContain('Another organization has that slug.');
	for (const wrong of ['', 'a b', 'a/b', '../admin', '-a', 'a--b', 'ä', 'a'.repeat(101)]) {
		expect((await move(slug, wrong)).status, wrong).toBe(400);
	}
	expect((await owner.get(`/o/${slug}`)).status).toBe(200);

	expect(await move(slug, ' Moved-2 ')).toMatchObject({
		status: 303,
		location: '/o/moved-2/settings'
	});
	expect((await owner.get('/o/moved-2')).body).toContain('mover.localhost');
	expect((await owner.get(`/o/${slug}`)).status).toBe(404);
	expect((await bub.open('mover.localhost', '/menu')).status).toBe(302);
	expect(await bub.createOrganization(owner, 'Mover')).toBe(slug);
});
