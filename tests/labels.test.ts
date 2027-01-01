import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startInstance, type Instance, type Visitor } from './support/instance.ts';

let bub: Instance;
let owner: Visitor;
let domain: string;

beforeAll(async () => {
	bub = await startInstance();
	owner = await bub.signUp('Owner');
	await bub.createOrganization(owner, 'Market');
	const reply = await owner.submit('/o/market/domains', { hostname: 'go.localhost' });
	domain = reply.location!.split('/').pop()!;
});
afterAll(() => bub.stop());

let counter = 0;
const unique = (prefix: string) => `${prefix}${++counter}`;

const newest = (table: 'folder' | 'tag' | 'link') =>
	bub.db.prepare(`SELECT id FROM ${table} ORDER BY rowid DESC LIMIT 1`).pluck().get() as string;

async function addFolder(name = unique('Folder')) {
	expect((await owner.submit('/o/market/folders?/add', { name })).status).toBe(200);
	return { id: newest('folder'), name };
}

async function addTag(name = unique('Tag'), color = 'green') {
	expect((await owner.submit('/o/market/tags?/add', { name, color })).status).toBe(200);
	return { id: newest('tag'), name };
}

const submitLink = (fields: Record<string, string>) =>
	owner.submit('/o/market/links/new', {
		domain,
		destination: 'https://example.com/',
		path: unique('p'),
		...fields
	});

/** Creates a link and returns its id and path. */
async function addLink(fields: Record<string, string> = {}) {
	const path = unique('link');
	expect((await submitLink({ path, ...fields })).status).toBe(303);
	return { id: newest('link'), path };
}

/** The paths that the links page lists. */
async function list(query: string) {
	const { body } = await owner.get(`/o/market?${query}`);
	return [...body.matchAll(/aria-label="Copy go\.localhost\/([^"]*)"/g)].map(([, path]) => path);
}

const labelsOf = (link: string) => ({
	folder: bub.db.prepare('SELECT folder_id FROM link WHERE id = ?').pluck().get(link),
	tags: bub.db.prepare('SELECT tag_id FROM link_tag WHERE link_id = ?').pluck().all(link).sort()
});

describe('folders', () => {
	test('narrow the links down, also to those without one', async () => {
		const folder = await addFolder();
		const sorted = await addLink({ folder: folder.id });
		const unsorted = await addLink({ folder: 'none' });
		const unmentioned = await addLink();

		expect(await list(`folder=${folder.id}`)).toEqual([sorted.path]);
		expect(await list('folder=nowhere')).toEqual([]);
		const uncategorized = await list('folder=none');
		expect(uncategorized).toEqual(expect.arrayContaining([unsorted.path, unmentioned.path]));
		expect(uncategorized).not.toContain(sorted.path);
	});

	test('leave their links uncategorized when they are deleted', async () => {
		const folder = await addFolder();
		const link = await addLink({ folder: folder.id });
		await owner.submit('/o/market/folders?/delete', { id: folder.id });

		expect(labelsOf(link.id).folder).toBeNull();
		expect(await list('folder=none')).toContain(link.path);
		expect((await owner.get('/o/market/folders')).body).not.toContain(folder.name);
	});

	test("can't be called like the links without one", async () => {
		const reply = await owner.submit('/o/market/folders?/add', { name: 'uncategorized' });
		expect(reply.status).toBe(400);
	});
});

describe('tags', () => {
	test('narrow the links down to those that have all of them', async () => {
		const [first, second] = [await addTag(), await addTag()];
		const both = await addLink({ tags: `${first.id},${second.id}` });
		const one = await addLink({ tags: first.id });

		expect((await list(`tag=${first.id}`)).sort()).toEqual([both.path, one.path].sort());
		expect(await list(`tag=${first.id},${second.id}`)).toEqual([both.path]);
		expect(await list(`tag=${second.id},${second.id}`)).toEqual([both.path]);
		expect(await list(`tag=${first.id}&q=${one.path}`)).toEqual([one.path]);
		expect(await list('tag=unknown')).toEqual([]);
	});

	test('show up next to the links, unlike folders', async () => {
		const [tag, folder] = [await addTag(), await addFolder()];
		const link = await addLink({ tags: tag.id, folder: folder.id });
		const { body } = await owner.get(`/o/market?q=${link.path}`);
		const row = body.slice(body.indexOf('<li'), body.indexOf('</ul>'));

		expect(row).toContain(`title="Links tagged ${tag.name}"`);
		expect(row).not.toContain(folder.name);
	});

	test('come off their links when they are deleted', async () => {
		const tag = await addTag();
		const link = await addLink({ tags: tag.id });
		await owner.submit('/o/market/tags?/delete', { id: tag.id });
		expect(labelsOf(link.id).tags).toEqual([]);
	});

	test.each(['', 'mauve', 'red;background:url(x)'])("can't have the color “%s”", async (color) => {
		const reply = await owner.submit('/o/market/tags?/add', { name: unique('Odd'), color });
		expect(reply.status).toBe(400);
	});
});

test('saving a link replaces its folder and tags, but only those the form mentions', async () => {
	const [folder, other] = [await addFolder(), await addFolder()];
	const [tag, another] = [await addTag(), await addTag()];
	const link = await addLink({ folder: folder.id, tags: tag.id });
	const save = async (fields: Record<string, string>) => {
		const reply = await owner.submit(`/o/market/links/${link.id}?/save`, {
			destination: 'https://example.com/',
			path: link.path,
			...fields
		});
		expect(reply.status).toBe(200);
		return labelsOf(link.id);
	};

	expect(await save({})).toEqual({ folder: folder.id, tags: [tag.id] });
	expect(await save({ folder: other.id })).toEqual({ folder: other.id, tags: [tag.id] });
	expect(await save({ tags: another.id })).toEqual({ folder: other.id, tags: [another.id] });
	expect(await save({ folder: 'none', tags: '' })).toEqual({ folder: null, tags: [] });
});

test('a link needs a folder and tags that exist', async () => {
	const tag = await addTag();
	expect((await submitLink({ folder: 'gone' })).status).toBe(400);
	expect((await submitLink({ folder: '' })).status).toBe(400);
	expect((await submitLink({ tags: `${tag.id},gone` })).status).toBe(400);
});

describe.each(['folder', 'tag'] as const)('the name of a %s', (kind) => {
	const submit = (action: string, fields: Record<string, string>) =>
		owner.submit(`/o/market/${kind}s?/${action}`, { color: 'red', ...fields });

	test('has to be there, short and unique', async () => {
		const name = unique('Winter');
		expect((await submit('add', { name: ` ${name} ` })).status).toBe(200);
		const id = newest(kind);
		for (const wrong of ['', '  ', 'x'.repeat(51), name, name.toUpperCase()]) {
			expect((await submit('add', { name: wrong })).status, wrong).toBe(400);
		}
		// It doesn't stand in its own way.
		expect((await submit('save', { id, name: name.toUpperCase() })).status).toBe(200);
		expect((await submit('save', { id: 'gone', name: unique('New') })).status).toBe(404);
	});

	test('is compared and sorted by more than the letters A to Z', async () => {
		const [zoo, summer] = [unique('Zoo'), unique('Été')];
		expect((await submit('add', { name: zoo })).status).toBe(200);
		expect((await submit('add', { name: summer })).status).toBe(200);
		// The last one looks the same, but has the accents as characters of their own.
		for (const same of [summer.toUpperCase(), summer.toLowerCase(), summer.normalize('NFD')]) {
			expect((await submit('add', { name: same })).status, same).toBe(400);
		}
		const plain = summer.replaceAll(/é/gi, 'e');
		expect((await submit('add', { name: plain })).status).toBe(200);

		const { id, name } = await (kind === 'folder' ? addFolder() : addTag());
		expect((await submit('save', { id, name: summer.toUpperCase() })).status).toBe(400);
		// Renaming takes the new name and frees the old one.
		const renamed = unique('Été');
		expect((await submit('save', { id, name: renamed })).status).toBe(200);
		expect((await submit('add', { name: renamed.toUpperCase() })).status).toBe(400);
		expect((await submit('add', { name })).status).toBe(200);

		const { body } = await owner.get(`/o/market/${kind}s`);
		expect(body.indexOf(summer)).toBeGreaterThan(-1);
		expect(body.indexOf(summer)).toBeLessThan(body.indexOf(zoo));
	});

	test('can be the same in another organization', async () => {
		const name = unique('Shared');
		expect((await submit('add', { name })).status).toBe(200);
		const slug = await bub.createOrganization(owner, unique('Second'));
		const reply = await owner.submit(`/o/${slug}/${kind}s?/add`, { name, color: 'red' });
		expect(reply.status).toBe(200);
	});
});

describe('selected links', () => {
	const change = (action: string, links: { id: string }[], fields: Record<string, string> = {}) =>
		owner.submit(`/o/market?/${action}`, { links: links.map(({ id }) => id).join(','), ...fields });
	const archivedAt = ({ id }: { id: string }) =>
		bub.db.prepare('SELECT archived_at FROM link WHERE id = ?').pluck().get(id);

	test('move to a folder and out of it together', async () => {
		const folder = await addFolder();
		const [first, second, other] = [await addLink(), await addLink(), await addLink()];

		expect((await change('move', [first, second], { folder: folder.id })).status).toBe(200);
		expect((await list(`folder=${folder.id}`)).sort()).toEqual([first.path, second.path].sort());
		expect(labelsOf(other.id).folder).toBeNull();

		for (const gone of ['gone', '']) {
			expect((await change('move', [first], { folder: gone })).status).toBe(400);
		}
		expect(labelsOf(first.id).folder).toBe(folder.id);
		expect((await change('move', [first], { folder: 'none' })).status).toBe(200);
		expect(await list(`folder=${folder.id}`)).toEqual([second.path]);
	});

	test('get and lose tags, but keep their others', async () => {
		const [kept, added, removed] = [await addTag(), await addTag(), await addTag()];
		const first = await addLink({ tags: `${kept.id},${removed.id}` });
		const second = await addLink({ tags: added.id });

		const reply = await change('tag', [first, second], { add: added.id, remove: removed.id });
		expect(reply.status).toBe(200);
		expect(labelsOf(first.id).tags).toEqual([added.id, kept.id].sort());
		expect(labelsOf(second.id).tags).toEqual([added.id]);

		const wrong = await change('tag', [first], { add: `${removed.id},gone`, remove: kept.id });
		expect(wrong.status).toBe(400);
		expect(labelsOf(first.id).tags).toEqual([added.id, kept.id].sort());
	});

	test('are archived, unarchived and deleted together', async () => {
		const [first, second, other] = [await addLink(), await addLink(), await addLink()];
		await change('archive', [first]);
		bub.db.prepare('UPDATE link SET archived_at = 1000 WHERE id = ?').run(first.id);
		await change('archive', [first, second]);
		expect(archivedAt(first)).toBe(1000);
		expect(archivedAt(second)).not.toBeNull();
		expect(archivedAt(other)).toBeNull();
		await change('unarchive', [first, second]);
		expect([archivedAt(first), archivedAt(second)]).toEqual([null, null]);

		// One that is gone already doesn't keep the rest from going.
		expect((await change('delete', [first, { id: 'gone' }, second])).status).toBe(200);
		const left = await list('');
		expect(left).toContain(other.path);
		expect(left).not.toContain(first.path);
		expect(left).not.toContain(second.path);
	});

	test('can be 200 at most per request', async () => {
		const link = await addLink();
		const others = (count: number) =>
			Array.from({ length: count }, (_, id) => ({ id: `gone${id}` }));
		for (const action of ['move', 'tag', 'archive', 'delete']) {
			const reply = await change(action, [link, ...others(200)], { folder: 'none' });
			expect(reply.status, action).toBe(400);
		}
		expect(archivedAt(link)).toBeNull();
		expect((await change('archive', [link, ...others(199)])).status).toBe(200);
		expect(archivedAt(link)).not.toBeNull();
	});

	test('can be everything that a search and filters find, on all pages', async () => {
		const [folder, tag] = [await addFolder(), await addTag()];
		const links: { id: string; path: string }[] = [];
		for (let index = 0; index < 27; index++) links.push(await addLink({ folder: folder.id }));
		await change('tag', [links[0]], { add: tag.id });
		await change('archive', [links[0]]);
		const matching = async (query: string, slug = 'market') =>
			JSON.parse((await owner.get(`/o/${slug}/links/matching?${query}`)).body) as {
				id: string;
				state: string;
				folderId: string;
				tags: { id: string }[];
			}[];

		const found = await matching(`folder=${folder.id}&page=2`);
		expect(found.map(({ id }) => id).sort()).toEqual(links.map(({ id }) => id).sort());
		expect(found.find(({ id }) => id === links[0].id)).toMatchObject({
			state: 'archived',
			folderId: folder.id,
			tags: [{ id: tag.id }]
		});
		expect(await matching(`folder=${folder.id}&tag=${tag.id}`)).toHaveLength(1);
		expect(await matching(`folder=${folder.id}&q=${links[3].path}&tag=${tag.id}`)).toEqual([]);

		const slug = await bub.createOrganization(owner, unique('Empty'));
		expect(await matching('', slug)).toEqual([]);
	});

	test('have to belong to the organization, like their folder and tags', async () => {
		const link = await addLink();
		const [folder, tag] = [await addFolder(), await addTag()];
		const slug = await bub.createOrganization(owner, unique('Rival'));
		const before = labelsOf(link.id);
		for (const action of ['move', 'tag', 'archive', 'delete']) {
			await owner.submit(`/o/${slug}?/${action}`, { links: link.id, folder: 'none' });
		}
		const move = await owner.submit(`/o/${slug}?/move`, { links: link.id, folder: folder.id });
		const add = await owner.submit(`/o/${slug}?/tag`, { links: link.id, add: tag.id });
		expect([move.status, add.status]).toEqual([400, 400]);
		expect(labelsOf(link.id)).toEqual(before);
		expect(archivedAt(link)).toBeNull();
	});
});
