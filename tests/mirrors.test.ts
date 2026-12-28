import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startInstance, type Instance, type Visitor } from './support/instance.ts';

let bub: Instance;
let owner: Visitor;
let stranger: Visitor;

beforeAll(async () => {
	bub = await startInstance();
	owner = await bub.signUp('Owner');
	await bub.createOrganization(owner, 'Market');
	stranger = await bub.signUp('Stranger');
	await bub.createOrganization(stranger, 'Elsewhere');
});
afterAll(() => bub.stop());

type Domain = { hostname: string; id: string; page: string };

let counter = 0;

/** Adds a domain that no other test uses. */
async function addDomain(mirror?: Domain, person = owner, org = 'market'): Promise<Domain> {
	const hostname = `go${++counter}.localhost`;
	const fields = { hostname, ...(mirror && { mirror: mirror.id }) };
	const reply = await person.submit(`/o/${org}/domains`, fields);
	expect(reply.status).toBe(303);
	return { hostname, id: reply.location!.split('/').pop()!, page: reply.location! };
}

const setMirror = (domain: Domain, mirror: string) =>
	owner.submit(`${domain.page}?/save`, { mirror, mode: 'default' });

/** The fields for a link at a main path, with aliases that are each on a domain of their own. */
function linkForm(path: string, aliases: [Domain, string][] = [], domain?: Domain) {
	const form = new URLSearchParams({ destination: 'https://example.com/' });
	if (domain) form.set('domain', domain.id);
	form.append('path', path);
	for (const [{ id }, alias] of aliases) {
		form.append('aliasDomain', id);
		form.append('path', alias);
	}
	return form;
}

const submitLink = (domain: Domain, path: string, aliases?: [Domain, string][]) =>
	owner.submit('/o/market/links/new', linkForm(path, aliases, domain));

/** Creates a link and returns the address of its page. */
async function addLink(...link: Parameters<typeof submitLink>): Promise<string> {
	expect((await submitLink(...link)).status).toBe(303);
	const newest = bub.db.prepare('SELECT id FROM link ORDER BY rowid DESC LIMIT 1').pluck();
	return `/o/market/links/${newest.get() as string}`;
}

const statusAt = async ({ hostname }: Domain, path: string) =>
	(await bub.open(hostname, path)).status;

/** The page without the comments that Svelte leaves between texts. */
const read = async (target: string) =>
	(await owner.get(target)).body.replace(/<!--.*?-->/g, '').replace(/\s+/g, ' ');

describe('moving a link to another domain', () => {
	const move = (link: string, ...form: Parameters<typeof linkForm>) =>
		owner.submit(`${link}?/save`, linkForm(...form));

	test('changes where it works, and keeps its clicks', async () => {
		const [from, to] = [await addDomain(), await addDomain()];
		const link = await addLink(from, '/menu');
		await statusAt(from, '/menu');
		// As stored by versions that didn't know the domain of a click.
		bub.db.prepare('UPDATE click SET hostname = NULL WHERE link_id = ?').run(link.split('/').pop());

		expect((await move(link, '/menu', [], to)).status).toBe(200);
		expect(await statusAt(from, '/menu')).toBe(404);
		expect(await statusAt(to, '/menu')).toBe(302);
		const hostnames = bub.db
			.prepare('SELECT hostname FROM click WHERE link_id = ? ORDER BY id')
			.pluck()
			.all(link.split('/').pop());
		expect(hostnames).toEqual([from.hostname, to.hostname]);
		expect(await read(link)).toContain(`${from.hostname}/menu`);

		// It now goes with its new domain instead of the old one.
		await owner.submit(`${from.page}?/delete`, { hostname: from.hostname });
		expect(await statusAt(to, '/menu')).toBe(302);
	});

	test('can keep the old address as an alias', async () => {
		const [from, to] = [await addDomain(), await addDomain()];
		const link = await addLink(from, '/menu');
		expect((await move(link, '/menu', [[from, '/menu']], to)).status).toBe(200);
		expect(await statusAt(from, '/menu')).toBe(302);
		expect(await statusAt(to, '/menu')).toBe(302);
	});

	test('leaves it where it is if the form names no domain', async () => {
		const from = await addDomain();
		const link = await addLink(from, '/menu');
		expect((await move(link, '/food')).status).toBe(200);
		expect(await statusAt(from, '/food')).toBe(302);
	});

	test("fails for a mirror, another organization's domain and a path in use", async () => {
		const [from, busy] = [await addDomain(), await addDomain()];
		const mirror = await addDomain(busy);
		const foreign = await addDomain(undefined, stranger, 'elsewhere');
		await addLink(busy, '/menu');
		const link = await addLink(from, '/menu');

		for (const domain of [mirror, foreign, busy]) {
			expect((await move(link, '/menu', [], domain)).status).toBe(400);
		}
		expect(await statusAt(from, '/menu')).toBe(302);
	});
});

describe('an alias on another domain', () => {
	test('works there, and only there', async () => {
		const [main, other] = [await addDomain(), await addDomain()];
		await addLink(main, '/menu', [[other, '/food']]);

		expect(await statusAt(main, '/menu')).toBe(302);
		expect(await statusAt(other, '/food')).toBe(302);
		expect(await statusAt(main, '/food')).toBe(404);
		expect(await statusAt(other, '/menu')).toBe(404);
	});

	test('can have the main path, and is counted apart from it', async () => {
		const [main, other] = [await addDomain(), await addDomain()];
		const link = await addLink(main, '/menu', [[other, '/menu']]);
		await bub.open(main.hostname, '/menu');
		await bub.open(other.hostname, '/menu');
		await bub.open(other.hostname, '/menu');

		const page = await read(link);
		expect(page).toContain(`${main.hostname}/menu</td><td>1</td>`);
		expect(page).toContain(`${other.hostname}/menu</td><td>2</td>`);

		expect((await owner.submit(`${link}?/save`, linkForm('/menu'))).status).toBe(200);
		expect(await statusAt(other, '/menu')).toBe(404);
		expect(await read(link)).toContain(`${other.hostname}/menu (removed)</td><td>2</td>`);
	});

	test("can't take a path that is in use there", async () => {
		const [main, other] = [await addDomain(), await addDomain()];
		await addLink(other, '/food');
		const refused = await submitLink(main, '/menu', [[other, '/food']]);
		expect(refused.status).toBe(400);
		expect(refused.body).toContain(`${other.hostname}/food already belongs to another link.`);
		// Each path is free where it is wanted, though both are in use on the other domain.
		await addLink(main, '/food', [[other, '/menu']]);
	});

	test("can't be on a domain that is unverified, a mirror or another organization's", async () => {
		const main = await addDomain();
		const reply = await owner.submit('/o/market/domains', { hostname: 'unverified.example' });
		const unverified = { hostname: '', id: reply.location!.split('/').pop()!, page: '' };
		const foreign = await addDomain(undefined, stranger, 'elsewhere');
		const link = await addLink(main, '/kept');
		for (const domain of [unverified, foreign, await addDomain(main)]) {
			expect(await submitLink(main, '/menu', [[domain, '/a']])).toMatchObject({ status: 400 });
			const saved = await owner.submit(`${link}?/save`, linkForm('/kept', [[domain, '/a']]));
			expect(saved.status).toBe(400);
		}
	});

	test('goes with its domain, while the link stays', async () => {
		const [main, other] = [await addDomain(), await addDomain()];
		await addLink(main, '/menu', [[other, '/menu']]);
		await owner.submit(`${other.page}?/delete`);
		expect(await statusAt(other, '/menu')).toBe(404);
		expect(await statusAt(main, '/menu')).toBe(302);
	});

	test('is found by its domain', async () => {
		const [main, other] = [await addDomain(), await addDomain()];
		const link = await addLink(main, '/menu', [[other, '/food']]);
		for (const query of [`domain=${other.hostname}`, `q=${other.hostname}/food`]) {
			expect(await read(`/o/market?${query}`)).toContain(link);
		}
		expect(await read(`/o/market?q=${other.hostname}/menu`)).not.toContain(link);
	});
});

describe('a mirror', () => {
	test('has all links of the other domain, also later ones and aliases', async () => {
		const [main, other] = [await addDomain(), await addDomain()];
		await addLink(main, '/before');
		const mirror = await addDomain(main);
		const link = await addLink(main, '/after');
		await addLink(other, '/other', [[main, '/alias']]);

		for (const path of ['/before', '/after', '/alias']) {
			expect(await statusAt(mirror, path), path).toBe(302);
		}
		expect(await statusAt(mirror, '/other')).toBe(404);
		expect(await read(link)).toContain('1 click<');
		expect(await read(`/o/market?q=${mirror.hostname}/after`)).toContain(link);

		await owner.submit(`${main.page}?/save`, { mode: 'html', html: 'Nothing to see' });
		expect((await bub.open(mirror.hostname, '/nope')).body).toBe('Nothing to see');
	});

	test("can't have links or be chosen for them", async () => {
		const main = await addDomain();
		const mirror = await addDomain(main);
		expect(await submitLink(mirror, '/menu')).toMatchObject({ status: 400 });
		const form = await read('/o/market/links/new');
		expect(form).toContain(main.hostname);
		expect(form).not.toContain(mirror.hostname);
	});

	test('can be turned on and off, but only without links', async () => {
		const [main, domain] = [await addDomain(), await addDomain()];
		await addLink(main, '/menu');
		expect(await setMirror(domain, main.id)).toMatchObject({ status: 200 });
		expect(await statusAt(domain, '/menu')).toBe(302);
		expect(await setMirror(domain, 'none')).toMatchObject({ status: 200 });
		expect(await statusAt(domain, '/menu')).toBe(404);

		await addLink(main, '/alias', [[domain, '/alias']]);
		expect(await setMirror(domain, main.id)).toMatchObject({ status: 400 });
	});

	test("can't mirror itself, a mirror or another organization's domain", async () => {
		const [main, domain] = [await addDomain(), await addDomain()];
		const mirror = await addDomain(main);
		const foreign = await addDomain(undefined, stranger, 'elsewhere');
		for (const target of [domain.id, mirror.id, foreign.id, 'nonsense']) {
			expect(await setMirror(domain, target), target).toMatchObject({ status: 400 });
			const added = { hostname: `new${++counter}.localhost`, mirror: target };
			if (target === domain.id) continue;
			expect(await owner.submit('/o/market/domains', added)).toMatchObject({ status: 400 });
		}
		// What is mirrored can't become a mirror either.
		expect(await setMirror(main, domain.id)).toMatchObject({ status: 400 });
	});

	test('becomes a normal domain when the other one is deleted', async () => {
		const main = await addDomain();
		const mirror = await addDomain(main);
		await owner.submit(`${main.page}?/delete`);
		await addLink(mirror, '/own');
		expect(await statusAt(mirror, '/own')).toBe(302);
	});
});
