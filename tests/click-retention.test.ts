import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import {
	emailOf,
	PASSWORD,
	startInstance,
	type Instance,
	type Visitor
} from './support/instance.ts';

const DAY = 86_400_000;
const today = Math.floor(Date.now() / DAY) * DAY;

let directory: string;
let file: string;
let bub: Instance;
let admin: Visitor;
let link: string;

const start = async () => (bub = await startInstance({ DATABASE_URL: file }));

beforeAll(async () => {
	directory = await mkdtemp(path.join(tmpdir(), 'bub-test-'));
	file = path.join(directory, 'bub.db');
	await start();
	admin = await bub.signUp('Root');
	await bub.createOrganization(admin, 'Market');
	const added = await admin.submit('/o/market/domains', { hostname: 'go.localhost' });
	await admin.submit('/o/market/links/new', {
		domain: added.location!.split('/').pop()!,
		destination: 'https://example.com/',
		path: '/menu'
	});
	link = bub.db.prepare<[], string>('SELECT id FROM link').pluck().get()!;
	bub.db.prepare('UPDATE link SET created_at = ?').run(today - 1000 * DAY);
});
afterAll(async () => {
	await bub.stop();
	await rm(directory, { recursive: true, maxRetries: 5, retryDelay: 100 });
});

beforeEach(async () => {
	expect((await keep('forever')).status).toBe(200);
	bub.db.exec('DELETE FROM click');
});

const keep = (value: string) => admin.submit('/admin?/clicks', { keep: value });

function addClicks(clicks: { at: number; path: string; referrer?: string; bot?: boolean }[]) {
	const insert = bub.db.prepare(
		'INSERT INTO click (link_id, path, referrer, bot, created_at) VALUES (?, ?, ?, ?, ?)'
	);
	bub.db.transaction(() => {
		for (const { at, path, referrer = null, bot = false } of clicks) {
			insert.run(link, path, referrer, Number(bot), at);
		}
	})();
}

const stored = () =>
	bub.db.prepare<[], string>('SELECT path FROM click ORDER BY path').pluck().all();

test('without a limit, clicks stay', async () => {
	addClicks([{ at: today - 900 * DAY, path: 'ancient' }]);
	await bub.stop();
	await start();
	await login();

	const { body } = await admin.get(`/o/market/links/${link}`);
	expect(body).toContain('All time');
	expect(body).toContain('1 click<');
	expect(stored()).toEqual(['ancient']);
});

test('a limit deletes older clicks, with everything known about them', async () => {
	const secret = 'https://private.example/only-in-this-click';
	addClicks([
		{ at: today - 29 * DAY, path: 'first-day-kept' },
		{ at: today - 29 * DAY - 1, path: 'just-too-old' },
		{ at: today - 400 * DAY, path: 'old', referrer: secret },
		{ at: today - 400 * DAY, path: 'old-bot', bot: true },
		{ at: Date.now(), path: 'today' }
	]);
	const onDisk = async () => {
		bub.db.pragma('wal_checkpoint(TRUNCATE)');
		return (await readFile(file)).includes(secret);
	};
	expect(await onDisk()).toBe(true);

	const saved = await keep('30');
	expect(saved.status).toBe(200);
	expect(saved.body).toContain('For 30 days');
	await expect.poll(stored).toEqual(['first-day-kept', 'today']);
	expect(await onDisk()).toBe(false);

	// The statistics cover exactly what is left, instead of showing empty months before it.
	const { body } = await admin.get(`/o/market/links/${link}`);
	expect(body).toContain('2 clicks<');
	expect(body).not.toContain('All time');
	expect(body.match(/style="height:/g)).toHaveLength(30);
});

test('a limit applies to any number of clicks', async () => {
	const many = Array.from({ length: 1700 }, () => ({ at: today - 100 * DAY, path: 'old' }));
	addClicks([...many, { at: today - 80 * DAY, path: 'recent' }]);
	await keep('90');
	await expect.poll(stored).toEqual(['recent']);
});

test('clicks that got too old meanwhile are deleted when bub starts', async () => {
	await keep('365');
	await bub.stop();
	await start();
	addClicks([
		{ at: today - 400 * DAY, path: 'old' },
		{ at: today - 300 * DAY, path: 'recent' }
	]);
	await bub.stop();
	await start();
	await expect.poll(stored).toEqual(['recent']);
	await login();
});

test.each(['', '0', '-30', '1', '30.5', 'never'])('"%s" is no limit to choose', async (value) => {
	addClicks([{ at: today - 900 * DAY, path: 'ancient' }]);
	expect((await keep(value)).status).toBe(400);
	expect((await admin.get('/admin')).body).toContain('Until their link is deleted');
	expect(stored()).toEqual(['ancient']);
});

/** The secret for sessions differs each time the instance starts. */
async function login() {
	admin = bub.visitor();
	const reply = await admin.submit('/login', { email: emailOf('Root'), password: PASSWORD });
	expect(reply.status).toBe(303);
}
