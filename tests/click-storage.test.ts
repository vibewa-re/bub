import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp, open, rm, stat, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { statOf, tableOf } from './support/analytics.ts';
import {
	emailOf,
	PASSWORD,
	startInstance,
	type Instance,
	type Visitor
} from './support/instance.ts';

const DAY = 86_400_000;

let directory: string;
let file: string;
let bub: Instance;
let owner: Visitor;
let domain: string;

beforeAll(async () => {
	// With words in its name that bub must not take for what DuckDB says about the file.
	directory = await mkdtemp(path.join(tmpdir(), 'bub-test-corrupt-checksum-'));
	file = path.join(directory, 'bub.db');
	bub = await startInstance({ DATABASE_URL: file });
	owner = await bub.signUp('Owner');
	await bub.createOrganization(owner, 'Market');
	const added = await owner.submit('/o/market/domains', { hostname: 'go.localhost' });
	domain = added.location!.split('/').pop()!;
});
afterAll(async () => {
	await bub.stop();
	await rm(directory, { recursive: true, maxRetries: 5, retryDelay: 100 });
});

async function restart(settings: Record<string, string>, cut = false) {
	await (cut ? bub.kill() : bub.stop());
	await start(settings);
}

async function start(settings: Record<string, string> = {}) {
	bub = await startInstance({ DATABASE_URL: file, ...settings });
	owner = bub.visitor();
	const reply = await owner.submit('/login', { email: emailOf('Owner'), password: PASSWORD });
	expect(reply.status).toBe(303);
}

async function addLink(path: string) {
	const form = { domain, destination: 'https://example.com/', path };
	expect((await owner.submit('/o/market/links/new', form)).status).toBe(303);
	const find = bub.db.prepare('SELECT link_id FROM link_path WHERE path = ?').pluck();
	return find.get(path.slice(1)) as string;
}

const waiting = () => bub.db.prepare('SELECT count(*) FROM click_pending').pluck().get();
const page = async () => (await owner.get('/o/market/analytics?period=all')).body;
const counted = async () => {
	const [{ clicks }] = await bub.inCounts<{ clicks: number }>(
		'SELECT coalesce(sum(clicks + bots), 0)::INTEGER AS clicks FROM click_count'
	);
	return clicks;
};

test('clicks are counted right away, stay after a restart, and go with their link', async () => {
	const menu = await addLink('/menu');
	const query = '/menu?utm_campaign=winter&utm_source=poster';
	await bub.open('go.localhost', query, { referrer: 'https://example.org/' });
	await bub.open('go.localhost', '/menu');
	await bub.open('go.localhost', '/menu', { userAgent: 'curl/8.19.0' });
	bub.addClicks(menu, [{ at: Date.now() - 100 * DAY, browser: 'Firefox' }]);
	expect(statOf(await page(), 'Clicks')).toBe('3');
	expect(waiting()).toBe(0);
	// Where the visitors were isn't looked up yet, but has its place.
	expect(await bub.inCounts('SELECT DISTINCT country, region, city FROM click_count')).toEqual([
		{ country: '', region: '', city: '' }
	]);

	await restart({});
	const food = await addLink('/food');
	await bub.open('go.localhost', '/food?utm_term=lunch', { referrer: 'https://example.org/' });
	await bub.open('go.localhost', '/food', { userAgent: 'curl/8.19.0' });
	expect(statOf(await page(), 'Clicks')).toBe('4');
	expect(await counted()).toBe(6);

	await owner.submit(`/o/market/links/${food}?/delete`);
	const body = await page();
	expect(statOf(body, 'Clicks')).toBe('3');
	expect(statOf(body, 'Bots left out')).toBe('1');
	expect(tableOf(body, 'Came from')).toEqual(['Direct or unknown: 2', 'example.org: 1']);
	expect(await counted()).toBe(4);
});

/** Puts a click on the list of those that wait to be counted, while bub is stopped. */
function addWaiting(linkId: string, id?: number) {
	const db = new Database(file);
	const organizationId = db.prepare('SELECT id FROM organization').pluck().get();
	const click = {
		organizationId,
		linkId,
		hour: Math.floor(Date.now() / 3_600_000),
		hostname: 'go.localhost',
		path: 'late',
		...Object.fromEntries(
			['site', 'browser', 'os', 'device', 'utmSource', 'utmMedium'].map((key) => [key, ''])
		),
		utmCampaign: '',
		utmTerm: '',
		utmContent: '',
		bot: false
	};
	db.prepare("INSERT INTO click_pending (id, kind, body) VALUES (?, 'click', ?)").run(
		id ?? null,
		JSON.stringify(click)
	);
	db.close();
}

test('clicks that wait while bub is stopped are counted once it runs again', async () => {
	bub.forgetClicks();
	const link = await addLink('/late');
	expect(statOf(await page(), 'Clicks')).toBeUndefined();
	await bub.stop();
	addWaiting(link);
	addWaiting(link);
	await restart({});
	expect(statOf(await page(), 'Clicks')).toBe('2');
	expect(waiting()).toBe(0);
});

test('a click that was counted before bub stopped is not counted again', async () => {
	const link = await addLink('/twice');
	await bub.open('go.localhost', '/twice');
	const before = await counted();
	const last = bub.db
		.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'click_pending'")
		.pluck()
		.get() as number;
	await bub.stop();
	// As if bub had stopped after counting it, but before taking it off the list.
	addWaiting(link, last);
	await restart({});
	expect(waiting()).toBe(0);
	expect(await counted()).toBe(before);
});

test('clicks that can not be taken off the list are still counted once, and pages work', async () => {
	await addLink('/stuck');
	await bub.open('go.localhost', '/stuck');
	const before = await counted();
	// As with a database that is busy, or a disk that is full.
	bub.db.exec(
		"CREATE TRIGGER stuck BEFORE DELETE ON click_pending BEGIN SELECT RAISE(ABORT, 'not now'); END"
	);
	try {
		for (let opened = 1; opened <= 3; opened++) {
			await bub.open('go.localhost', '/stuck');
			expect((await owner.get('/o/market/analytics?period=all')).status).toBe(200);
			expect(await counted()).toBe(before + opened);
		}
		expect(waiting()).toBe(3);
	} finally {
		bub.db.exec('DROP TRIGGER stuck');
	}
	await bub.open('go.localhost', '/stuck');
	await page();
	expect(await counted()).toBe(before + 4);
	expect(waiting()).toBe(0);
});

test('counts stay when only their latest changes were cut off by a power cut', async () => {
	const link = await addLink('/torn');
	bub.addClicks(link, [{ at: Date.now() }, { at: Date.now() }]);
	// Asking for a copy also puts everything so far into the file itself.
	const before = await counted();
	bub.addClicks(link, [{ at: Date.now() }]);
	await page();
	await bub.kill();
	const wal = `${file}-clicks.wal`;
	const { size } = await stat(wal);
	expect(size).toBeGreaterThan(200);
	const torn = await open(wal, 'r+');
	await torn.write(Buffer.alloc(100), 0, 100, size - 100);
	await torn.close();
	const aside = (end: string) => readdirSync(directory).filter((name) => name.endsWith(end)).length;
	const whole = aside('.old');

	await start();
	const reply = await owner.submit('/login', { email: emailOf('Owner'), password: PASSWORD });
	expect(reply.status).toBe(303);
	const after = await counted();
	expect(after).toBeGreaterThanOrEqual(before);
	expect(after).toBeLessThanOrEqual(before + 1);
	// Only the changes were set aside, not the counts.
	expect(aside('.old.wal')).toBe(1);
	expect(aside('.old')).toBe(whole);
});

test('a second bub on the same database does not start, and costs the first nothing', async () => {
	const link = await addLink('/shared');
	bub.addClicks(link, [{ at: Date.now() }]);
	const before = await counted();
	await expect(startInstance({ DATABASE_URL: file })).rejects.toThrow(/lock/i);
	const aside = () => readdirSync(directory).filter((name) => name.endsWith('.old')).length;
	const set = aside();
	bub.addClicks(link, [{ at: Date.now() }]);
	await page();
	expect(await counted()).toBe(before + 1);
	await restart({});
	expect(await counted()).toBe(before + 1);
	expect(aside()).toBe(set);
}, 30_000);

test('clicks are counted when the database is older than the counts', async () => {
	const link = await addLink('/older');
	await bub.open('go.localhost', '/older');
	const before = await counted();
	await bub.stop();
	// As after a power cut that cost the database its last changes, or with a copy of it put back:
	// it hands out numbers again that the counts have seen.
	const db = new Database(file);
	db.exec("UPDATE sqlite_sequence SET seq = 0 WHERE name = 'click_pending'");
	db.close();
	await restart({});
	bub.addClicks(link, [{ at: Date.now() }, { at: Date.now() }]);
	await bub.open('go.localhost', '/older');
	await page();
	expect(await counted()).toBe(before + 3);
	await restart({});
	expect(await counted()).toBe(before + 3);
});

test.each([
	['is gone', 'gone', async () => rm(`${file}-clicks`)],
	[
		'is not a file of counts',
		'other',
		() => writeFile(`${file}-clicks`, 'something else entirely')
	],
	['was cut short', 'short', () => truncate(`${file}-clicks`, 12_288)]
])('bub starts, and counts anew, when the file with the counts %s', async (_, name, damage) => {
	const link = await addLink(`/damaged-${name}`);
	bub.addClicks(link, [{ at: Date.now() }]);
	expect(await counted()).toBeGreaterThan(0);
	await bub.stop();
	await rm(`${file}-clicks.wal`, { force: true });
	const aside = () => readdirSync(directory).filter((name) => name.endsWith('.old')).length;
	const before = aside();
	await damage();
	const lost = !existsSync(`${file}-clicks`);

	await restart({});
	bub.addClicks(link, [{ at: Date.now() }, { at: Date.now() }]);
	await page();
	expect(await counted()).toBe(2);
	// What can't be read is kept for someone to look at.
	expect(aside()).toBe(before + (lost ? 0 : 1));
	await restart({});
	expect(await counted()).toBe(2);
});

test('counts that belong to another database are set aside', async () => {
	const link = await addLink('/first');
	bub.addClicks(link, [{ at: Date.now() }]);
	expect(Number(statOf(await page(), 'Clicks'))).toBeGreaterThan(0);
	await bub.stop();
	for (const end of ['', '-wal', '-shm']) await rm(file + end, { force: true });
	const aside = () => readdirSync(directory).filter((name) => name.endsWith('.old')).length;
	const before = aside();

	bub = await startInstance({ DATABASE_URL: file });
	owner = await bub.signUp('Owner');
	await bub.createOrganization(owner, 'Market');
	const added = await owner.submit('/o/market/domains', { hostname: 'go.localhost' });
	domain = added.location!.split('/').pop()!;
	await addLink('/menu');
	await bub.open('go.localhost', '/menu');
	expect(statOf(await page(), 'Clicks')).toBe('1');
	expect(await counted()).toBe(1);
	expect(aside()).toBe(before + 1);
});

test('deleting a domain with more links than fit in one query forgets all their clicks', async () => {
	const id = bub.db.prepare("SELECT id FROM organization WHERE slug = 'market'").pluck().get();
	bub.db
		.prepare(
			"INSERT INTO domain (id, organization_id, hostname) VALUES ('large', ?, 'large.localhost')"
		)
		.run(id);
	const addLink = bub.db.prepare(
		"INSERT INTO link (id, domain_id, destination, created_at) VALUES (?, 'large', 'https://example.com/', 0)"
	);
	const addPath = bub.db.prepare(
		"INSERT INTO link_path (domain_id, path, link_id, position) VALUES ('large', ?, ?, 0)"
	);
	bub.db.transaction(() => {
		for (let number = 0; number < 40_000; number++) {
			addLink.run(`large-${number}`);
			addPath.run(`p${number}`, `large-${number}`);
		}
	})();
	bub.addClicks('large-39999', [{ at: Date.now() }]);
	const before = await counted();

	expect((await owner.submit('/o/market/domains/large?/delete')).status).toBe(303);
	expect(await counted()).toBe(before - 1);
});

test.each([
	['ANALYTICS_MEMORY_MB', '32'],
	['ANALYTICS_MEMORY_MB', 'plenty']
])('bub does not start with %s=%s', async (name, value) => {
	await expect(startInstance({ [name]: value })).rejects.toThrow(name);
});

test('settings that Compose passes on empty count as not set', async () => {
	const names = ['ANALYTICS_MEMORY_MB'];
	const other = await startInstance(Object.fromEntries(names.map((name) => [name, ''])));
	await other.stop();
});
