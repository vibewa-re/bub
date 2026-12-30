import { randomBytes } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout } from 'node:timers/promises';
import { createGunzip, gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { LocationFile } from '../src/lib/server/locations/file.ts';
import { fromTar } from '../src/lib/server/locations/tar.ts';
import { filtersOf, tableOf } from './support/analytics.ts';
import { startInstance, type Instance, type Visitor } from './support/instance.ts';

const london = { 'x-test-address': '81.2.69.142' };
const milton = { 'x-test-address': '216.160.83.56' };

let directory: string;
beforeAll(async () => {
	directory = await mkdtemp(path.join(tmpdir(), 'bub-locations-'));
});
afterAll(() => rm(directory, { recursive: true, force: true }));

const database = 'tests/support/GeoIP2-City-Test.mmdb';

describe('a database', () => {
	test.each([
		['81.2.69.142', 'GB', 'England', 'London'],
		['::ffff:81.2.69.142', 'GB', 'England', 'London'],
		['216.160.83.56', 'US', 'Washington', 'Milton'],
		['2001:218::1', 'JP', '', ''],
		['10.0.0.1', '', '', ''],
		['::1', '', '', ''],
		['nonsense', '', '', '']
	])('knows where %s is', (address, country, region, city) => {
		const file = new LocationFile(database);
		expect(file.find(address)).toEqual({ country, region, city });
		file.close();
	});

	test("isn't opened if it is something else", async () => {
		const other = path.join(directory, 'other');
		await writeFile(other, 'x'.repeat(5000));
		expect(() => new LocationFile(other)).toThrow('Not a MaxMind DB file');
	});
});

test('a file is taken out of an archive, however it arrives', async () => {
	const header = (name: string, size: number) => {
		const block = Buffer.alloc(512);
		block.write(name);
		block.write(size.toString(8), 124);
		return block;
	};
	const wanted = Buffer.from('0123456789'.repeat(70));
	const archive = Buffer.concat([
		header('a/readme.txt', 3),
		Buffer.from('abc'.padEnd(512, '\0')),
		header('a/b.mmdb', wanted.length),
		wanted,
		Buffer.alloc(1024 - wanted.length),
		Buffer.alloc(1024)
	]);
	const unpack = async (bytes: Buffer, step: number) => {
		async function* chunks() {
			for (let at = 0; at < bytes.length; at += step) {
				yield await Promise.resolve(bytes.subarray(at, at + step));
			}
		}
		const parts: Buffer[] = [];
		for await (const part of fromTar('.mmdb')(chunks())) parts.push(part);
		return Buffer.concat(parts);
	};
	for (const step of [1, 7, 512, 100_000]) expect(await unpack(archive, step)).toEqual(wanted);
	await expect(unpack(archive.subarray(0, 1600), 512)).rejects.toThrow('no complete file');
	await expect(unpack(archive.subarray(0, 1024), 512)).rejects.toThrow('no complete file');
});

test.each(['last', 'first'])('a large file that comes %s is written to the disk', async (place) => {
	const entry = (name: string, content: Buffer, type = '0') => {
		const block = Buffer.alloc(512);
		block.write(name);
		block.write(content.length.toString(8), 124);
		block.write(type, 156);
		return [block, content, Buffer.alloc((512 - (content.length % 512)) % 512)];
	};
	const wanted = randomBytes(5_000_001);
	const file = entry('a/b.mmdb', wanted);
	const other = entry('a/other.txt', randomBytes(1_000_000));
	const archive = gzipSync(
		Buffer.concat([
			// Only describes the file, although it has its name.
			...entry('PaxHeaders/b.mmdb', Buffer.from('20 path=a/b.mmdb'), 'x'),
			...(place === 'last' ? [...other, ...file] : [...file, ...other]),
			Buffer.alloc(10_240)
		])
	);
	const target = path.join(directory, place);
	const packed = Readable.from(
		(function* () {
			for (let at = 0; at < archive.length; at += 65_536) yield archive.subarray(at, at + 65_536);
		})()
	);
	await pipeline(packed, createGunzip(), fromTar('.mmdb'), createWriteStream(target));
	expect((await readFile(target)).equals(wanted)).toBe(true);
});

describe('locations', () => {
	let bub: Instance;
	let root: Visitor;
	let file: string;

	beforeAll(async () => {
		file = path.join(directory, 'bub.db');
		bub = await startInstance({ DATABASE_URL: file });
		root = await bub.signUp('Root');
		await bub.createOrganization(root, 'Market');
		const reply = await root.submit('/o/market/domains', { hostname: 'go.localhost' });
		const domain = reply.location!.split('/').pop()!;
		await root.submit('/o/market/links/new', {
			domain,
			destination: 'https://example.com/',
			path: '/menu'
		});
	});
	afterAll(() => bub.stop());

	const inUse = (name: string) =>
		expect
			.poll(async () => (await root.get('/admin')).body, { timeout: 10_000 })
			.toContain(`In use: ${name}`);
	const page = async (query = '') => (await root.get(`/o/market/analytics${query}`)).body;
	const click = (headers: Record<string, string>, userAgent?: string) =>
		bub.open('go.localhost', '/menu', { headers, userAgent });
	const save = (fields: Record<string, string>) => root.submit('/admin?/locations', fields);

	test('of clicks are shown, but not those of bots', async () => {
		await inUse('DB-IP');
		await click(london);
		await click(london);
		await click(milton);
		await click({ 'x-test-address': '10.0.0.1' });
		await click(london, 'curl/8.19.0');

		const body = await page();
		expect(tableOf(body, 'Country')).toEqual([
			'United Kingdom: 2',
			'Unknown: 1',
			'United States: 1'
		]);
		expect(tableOf(body, 'Region')).toEqual([
			'England / GB: 2',
			'Unknown: 1',
			'Washington / US: 1'
		]);
		expect(tableOf(body, 'City')).toEqual([
			'London / England, GB: 2',
			'Unknown: 1',
			'Milton / Washington, US: 1'
		]);
		expect(body).toMatch(/<img[^>]* src="[^"]*\/GB\.[^"]*\.svg"/);
		expect(body).toContain('href="https://db-ip.com"');
		expect(
			await bub.inCounts('SELECT DISTINCT country, region, city FROM click_count WHERE bots > 0')
		).toEqual([{ country: '', region: '', city: '' }]);
	});

	test('narrow the clicks down', async () => {
		const query = `?city=${encodeURIComponent('US|Washington|Milton')}`;
		const body = await page(query);
		expect(filtersOf(body)).toEqual(['City: Milton, Washington, US']);
		expect(tableOf(body, 'Country')).toEqual(['United States: 1']);
		expect(tableOf(await page('?country=GB'), 'City')).toEqual(['London / England, GB: 2']);
		// Someone may enter anything there.
		expect(filtersOf(await page('?country=x'))).toEqual(['Country: x']);
	});

	test('work without the address of a visitor', async () => {
		expect((await click({ 'x-test-address': '' })).status).toBe(302);
		expect((await click({ 'x-test-address': 'nonsense' })).status).toBe(302);
	});

	test('come from MaxMind with an account there', async () => {
		const maxmind = { source: 'maxmind', accountId: '42' };
		expect((await save({ ...maxmind, licenseKey: '' })).status).toBe(400);
		expect((await save({ ...maxmind, accountId: 'x', licenseKey: 'right' })).status).toBe(400);
		const wrong = await save({ ...maxmind, licenseKey: 'wrong' });
		expect(wrong.status).toBe(400);
		expect(wrong.body).toContain('accept this account ID');
		await inUse('DB-IP');

		expect((await save({ ...maxmind, licenseKey: 'right' })).status).toBe(200);
		await inUse('MaxMind');
		const body = await page();
		expect(body).toContain('href="https://www.maxmind.com"');
		expect(body).not.toContain('href="https://db-ip.com"');

		// The key is stored, but neither readable there nor shown.
		const stored = bub.db.prepare('SELECT maxmind FROM settings').pluck().get();
		expect(stored).not.toContain('right');
		expect((await root.get('/admin')).body).not.toContain('"right"');
		expect((await save({ ...maxmind, licenseKey: '' })).status).toBe(200);
		expect((await save({ ...maxmind, accountId: '43', licenseKey: '' })).status).toBe(400);
	});

	test('can be turned off, which removes the database', async () => {
		expect(existsSync(`${file}-locations`)).toBe(true);
		expect((await save({ source: 'none' })).status).toBe(200);
		await expect.poll(() => existsSync(`${file}-locations`)).toBe(false);
		await click(london);
		const body = await page();
		expect(tableOf(body, 'Country')).toEqual([]);
		expect(body).not.toMatch(/db-ip|maxmind\.com/);
		expect((await save({ source: 'elsewhere' })).status).toBe(400);
	});
});

test('links work when the database is damaged', async () => {
	const bub = await startInstance({ TEST_BROKEN_LOCATIONS: '1' });
	const root = await bub.signUp('Root');
	await expect
		.poll(async () => (await root.get('/admin')).body, { timeout: 10_000 })
		.toContain('The download failed.');
	const later = /again at (\d\d):(\d\d) UTC/;
	// Tries again soon after new settings, however often it failed with those from before.
	for (const source of ['none', 'dbip', 'dbip', 'dbip', 'dbip']) {
		await root.submit('/admin?/locations', { source });
		if (source === 'none') continue;
		await expect.poll(async () => (await root.get('/admin')).body).toMatch(later);
	}
	const [, hours, minutes] = later.exec((await root.get('/admin')).body)!;
	const now = new Date();
	const wait = Number(hours) * 60 + Number(minutes) - now.getUTCHours() * 60 - now.getUTCMinutes();
	expect((wait + 1440) % 1440).toBeLessThanOrEqual(10);
	expect(existsSync(`${bub.db.name}-locations`)).toBe(false);
	await bub.createOrganization(root, 'Market');
	const reply = await root.submit('/o/market/domains', { hostname: 'go.localhost' });
	const domain = reply.location!.split('/').pop()!;
	await root.submit('/o/market/links/new', {
		domain,
		destination: 'https://example.com/',
		path: '/menu'
	});
	expect((await bub.open('go.localhost', '/menu', { headers: london })).status).toBe(302);
	expect(tableOf((await root.get('/o/market/analytics')).body, 'Country')).toEqual(['Unknown: 1']);
	await bub.stop();
});

test('an older database stays in use while there is no newer one', async () => {
	const file = path.join(directory, 'older.db');
	const older = await readFile(database);
	older.write('DBIP-City-X', older.lastIndexOf('GeoIP2-City'));
	await writeFile(`${file}-locations`, older);
	const bub = await startInstance({ DATABASE_URL: file, TEST_BROKEN_LOCATIONS: '1' });
	const root = await bub.signUp('Root');
	const admin = async () => (await root.get('/admin')).body;
	await expect.poll(admin, { timeout: 10_000 }).toContain('The download failed.');
	expect(await admin()).toContain('In use: DB-IP');
	await bub.stop();
});

test('a database is only downloaded again once there is a newer one', async () => {
	const now = new Date();
	const month = (ago: number) =>
		new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - ago)).toISOString().slice(0, 7);
	const file = path.join(directory, 'months.db');
	const log = path.join(directory, 'months.log');
	const asked = async () => (existsSync(log) ? await readFile(log, 'utf8') : '').split('\n');
	const start = (extra = {}) =>
		startInstance({ DATABASE_URL: file, TEST_LOCATIONS_LOG: log, ...extra });

	let bub = await start();
	await expect.poll(() => existsSync(`${file}-locations`), { timeout: 10_000 }).toBe(true);
	await bub.stop();
	expect(await asked()).toEqual([month(0), month(1), '']);

	await rm(log);
	bub = await start();
	await expect.poll(asked, { timeout: 10_000 }).toEqual([month(0), '']);
	// It would ask for the one of last month right after.
	await setTimeout(300);
	expect(await asked()).toEqual([month(0), '']);
	await bub.stop();

	bub = await start({ TEST_NEW_LOCATIONS: '1' });
	const root = await bub.signUp('Root');
	await expect
		.poll(async () => (await root.get('/admin')).body, { timeout: 10_000 })
		.toContain(`from ${month(0)}-01`);
	await bub.stop();
});

test('a MaxMind database that is too old is deleted', async () => {
	const file = path.join(directory, 'outdated.db');
	await copyFile(database, `${file}-locations`);
	const old = new Date(Date.now() - 31 * 86_400_000);
	await utimes(`${file}-locations`, old, old);
	const bub = await startInstance({ DATABASE_URL: file, TEST_BROKEN_LOCATIONS: '1' });
	await expect.poll(() => existsSync(`${file}-locations`), { timeout: 10_000 }).toBe(false);
	await bub.stop();
});
