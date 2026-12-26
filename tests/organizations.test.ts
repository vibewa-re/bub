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
	const tables = [
		'organization',
		'member',
		'invitation',
		'domain',
		'link',
		'link_path',
		'click',
		'click_count'
	];
	const contents = () =>
		tables.map((table) => bub.db.prepare(`SELECT * FROM "${table}" ORDER BY 1, 2`).all());
	const before = contents();

	const doomed = await bub.createOrganization(owner, 'Doomed');
	await addVisitedLink(doomed, 'doomed.localhost');
	const member = await bub.signUp('Member');
	const joined = await bub.invite(owner, doomed, emailOf('Member'));
	expect((await member.submit(`/invite/${joined}`)).status).toBe(303);
	const pending = await bub.invite(owner, doomed, emailOf('Guest'));

	expect(await owner.submit(`/o/${doomed}/settings?/delete`)).toMatchObject({
		status: 303,
		location: '/o'
	});

	expect(contents()).toEqual(before);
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
