import { existsSync, readdirSync, statSync } from 'node:fs';
import { copyFile, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { DuckDBInstance } from '@duckdb/node-api';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startInstance, type Instance } from './support/instance.ts';

let directory: string;

beforeAll(async () => {
	directory = await mkdtemp(path.join(tmpdir(), 'bub-test-'));
});
afterAll(() => rm(directory, { recursive: true, maxRetries: 5, retryDelay: 100 }));

/** Creates a database the way bub did when it had only the first `count` migrations. */
async function databaseBefore(count: number, name: string): Promise<Database.Database> {
	const migrations = path.join(directory, `drizzle-${count}`);
	await cp('drizzle', migrations, { recursive: true });
	const journalFile = path.join(migrations, 'meta/_journal.json');
	const journal = JSON.parse(await readFile(journalFile, 'utf8')) as { entries: unknown[] };
	journal.entries.length = count;
	await writeFile(journalFile, JSON.stringify(journal));

	const db = new Database(path.join(directory, name));
	// What bub adds to its connection for these migrations. The tables are empty when they run.
	db.function('is_bot', (agent) => Number(agent === null));
	db.function('site_of', (referrer) => (referrer ? '' : ''));
	migrate(drizzle(db), { migrationsFolder: migrations });
	return db;
}

const hasLog = (bub: Instance) =>
	bub.db.prepare("SELECT count(*) FROM sqlite_master WHERE name = 'click'").pluck().get() === 1;

/** Waits until the clicks from before the update are counted and their log is gone. */
const updated = (bub: Instance) => expect.poll(() => hasLog(bub), { timeout: 40_000 }).toBe(false);

test('clicks from before bots were recognized are sorted and counted when bub starts', async () => {
	const old = await databaseBefore(5, 'early.db');
	old.exec(`
		INSERT INTO organization (id, name, slug, created_at) VALUES ('org', 'Market', 'market', 0);
		INSERT INTO domain (id, organization_id, hostname, created_at) VALUES ('domain', 'org', 'go.localhost', 0);
		INSERT INTO link (id, domain_id, destination, created_at) VALUES ('link', 'domain', 'https://example.com/', 0);
	`);
	const insert = old.prepare(
		"INSERT INTO click (link_id, path, user_agent, referrer, created_at) VALUES ('link', 'menu', ?, ?, ?)"
	);
	const lastOfDay = 86_400_000 - 1;
	const browser = 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0';
	const bot = 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)';
	insert.run(browser, 'https://www.example.org/some/page', 0);
	insert.run(bot, 'https://example.org/', 0);
	insert.run(null, null, 0);
	insert.run(browser, 'https://example.org/', lastOfDay);
	insert.run(browser, 'not a url', lastOfDay + 1);
	old.close();
	const firefox = { browser: 'Firefox', os: 'Linux', device: 'Desktop' };
	const unknown = { browser: '', os: '', device: '' };
	const file = path.join(directory, 'early.db');

	const bub = await startInstance({ DATABASE_URL: file });
	try {
		await updated(bub);
		const counts = () =>
			bub.inCounts(`
				SELECT link_id, hour, hostname, path, site, browser, os, device,
					utm_source || utm_medium || utm_campaign || utm_term || utm_content AS campaign,
					sum(clicks)::INTEGER AS clicks, sum(bots)::INTEGER AS bots
				FROM click_count WHERE organization_id = 'org' GROUP BY ALL ORDER BY hour, site`);
		const menu = { link_id: 'link', hostname: 'go.localhost', path: 'menu', campaign: '' };
		const expected = [
			{ ...menu, ...unknown, hour: 0, site: '', clicks: 0, bots: 2 },
			{ ...menu, ...firefox, hour: 0, site: 'example.org', clicks: 1, bots: 0 },
			{ ...menu, ...firefox, hour: 23, site: 'example.org', clicks: 1, bots: 0 },
			{ ...menu, ...firefox, hour: 24, site: '', clicks: 1, bots: 0 }
		];
		expect(await counts()).toEqual(expected);

		// They aren't counted again when bub starts the next time.
		await bub.stop();
		const again = await startInstance({ DATABASE_URL: file });
		try {
			expect(
				await again.inCounts(`
					SELECT link_id, hour, hostname, path, site, browser, os, device,
						utm_source || utm_medium || utm_campaign || utm_term || utm_content AS campaign,
						sum(clicks)::INTEGER AS clicks, sum(bots)::INTEGER AS bots
					FROM click_count WHERE organization_id = 'org' GROUP BY ALL ORDER BY hour, site`)
			).toEqual(expected);
		} finally {
			await again.stop();
		}
	} finally {
		await bub.stop();
	}
});

describe('a database of the version before', () => {
	const CLICKS = 60_000;
	const HOUR = 3_600_000;
	const start = Date.UTC(2026, 0, 1);
	const template = () => path.join(directory, 'before.db');

	type Count = { link_id: string; hour: number; hostname: string; path: string; clicks: number };
	/** What the log says, counted by SQLite before bub touches anything. */
	let expected: Count[];
	let flaggedBots: number;

	beforeAll(async () => {
		const old = await databaseBefore(14, 'before.db');
		old.exec(`
			INSERT INTO organization (id, name, slug, created_at) VALUES ('one', 'One', 'one', 0), ('two', 'Two', 'two', 0);
			INSERT INTO domain (id, organization_id, hostname, created_at) VALUES
				('a', 'one', 'a.localhost', 0), ('b', 'one', 'b.localhost', 0), ('c', 'two', 'c.localhost', 0);
		`);
		const addLink = old.prepare(
			"INSERT INTO link (id, domain_id, destination, created_at) VALUES (?, ?, 'https://example.com/', 0)"
		);
		const links = Array.from({ length: 30 }, (_, number) => {
			const domain = ['a', 'b', 'c'][number % 3];
			addLink.run(`link-${number}`, domain);
			return { id: `link-${number}`, domain };
		});
		const agents = [
			'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
			'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
			'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
			'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
			// Not a bot to the version before, but one by now.
			'Dalvik/2.1.0 (Linux; U; Android 15; Pixel 9)',
			null
		];
		const insert = old.prepare(
			'INSERT INTO click (link_id, hostname, path, referrer, user_agent, bot, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
		);
		old.transaction(() => {
			for (let number = 0; number < CLICKS; number++) {
				const link = links[(number * 7) % links.length];
				const agent = agents[number % agents.length];
				insert.run(
					link.id,
					// The oldest don't say which domain they were on, and some were on an alias elsewhere.
					number % 4 === 0 ? null : number % 11 === 0 ? 'b.localhost' : `${link.domain}.localhost`,
					number % 5 === 0 ? 'alias' : 'menu',
					number % 3 === 0 ? null : `https://site${number % 40}.example/a/long/page?with=${number}`,
					agent,
					Number(agent === null || agent.startsWith('Slackbot')),
					start + (number % 2000) * HOUR + (number % 3599) * 1000
				);
			}
		})();
		// The counts per day of the version before, which the update replaces.
		old.exec(
			"INSERT INTO click_count SELECT link_id, created_at / 86400000, 'x.localhost', path, '', count(*) FROM click WHERE bot = 0 GROUP BY 1, 2, 4"
		);
		expected = old
			.prepare<[], Count>(
				`SELECT click.link_id, click.created_at / 3600000 AS hour,
					coalesce(click.hostname, domain.hostname) AS hostname, click.path, count(*) AS clicks
				FROM click JOIN link ON link.id = click.link_id JOIN domain ON domain.id = link.domain_id
				GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`
			)
			.all();
		flaggedBots = old.prepare('SELECT count(*) FROM click WHERE bot').pluck().get() as number;
		old.pragma('wal_checkpoint(TRUNCATE)');
		old.close();
	});

	async function copyOf(name: string) {
		const file = path.join(directory, name);
		await copyFile(template(), file);
		return file;
	}

	/** Asks a copy of the counts something. */
	async function snapshotOf<Row>(file: string, query: string): Promise<Row[]> {
		const instance = await DuckDBInstance.create(file, { access_mode: 'READ_ONLY' });
		const connection = await instance.connect();
		try {
			return (await connection.runAndReadAll(query)).getRowObjects() as Row[];
		} finally {
			connection.closeSync();
			instance.closeSync();
		}
	}

	const counted = (bub: Instance) =>
		bub.inCounts<Count>(
			`SELECT link_id, hour, hostname, path, sum(clicks + bots)::INTEGER AS clicks
			FROM click_count GROUP BY ALL ORDER BY ALL`
		);

	/** Everything is counted exactly once, and nothing of the old tables is left. */
	async function expectUpdated(bub: Instance) {
		await updated(bub);
		expect(await counted(bub)).toEqual(expected);
		const [{ clicks, bots, wrong }] = await bub.inCounts<Record<string, number>>(
			`SELECT sum(clicks)::INTEGER AS clicks, sum(bots)::INTEGER AS bots,
				count(*) FILTER (organization_id <> CASE WHEN link_id IN (${[2, 5, 8, 11, 14, 17, 20, 23, 26, 29]
					.map((number) => `'link-${number}'`)
					.join()}) THEN 'two' ELSE 'one' END)::INTEGER AS wrong
			FROM click_count`
		);
		expect(clicks + bots).toBe(CLICKS);
		// Those the version before knew, and those on Android's own client.
		expect(bots).toBe(flaggedBots + CLICKS / 6);
		expect(wrong).toBe(0);
		const tables = bub.db
			.prepare(
				"SELECT name FROM sqlite_master WHERE name IN ('click', 'click_count', 'click_link_idx')"
			)
			.all();
		expect(tables).toEqual([]);
		expect(bub.db.prepare('SELECT count(*) FROM click_pending').pluck().get()).toBe(0);
	}

	test('has every click counted, by link, hour, domain and path, before its log is deleted', async () => {
		const file = await copyOf('plain.db');
		const before = statSync(file).size;
		const bub = await startInstance({ DATABASE_URL: file });
		try {
			// Links work right away, and new clicks are counted next to the old ones.
			expect((await bub.open('a.localhost', '/nothing')).status).toBe(404);
			await expectUpdated(bub);
			const [{ referrers }] = await bub.inCounts<{ referrers: number }>(
				"SELECT count(*)::INTEGER AS referrers FROM click_count WHERE site LIKE '%/%' OR site LIKE '%?%'"
			);
			expect(referrers).toBe(0);
			// The space of the log is given back.
			bub.db.pragma('wal_checkpoint(TRUNCATE)');
			expect(statSync(file).size).toBeLessThan(before / 4);
		} finally {
			await bub.stop();
		}

		// Nothing is counted again, and nothing is lost, when bub starts the next time.
		const again = await startInstance({ DATABASE_URL: file });
		try {
			expect(await counted(again)).toEqual(expected);
		} finally {
			await again.stop();
		}
	}, 90_000);

	test('is counted exactly once when bub is cut off in the middle, twice', async () => {
		const file = await copyOf('cut.db');
		for (const wait of [250, 400]) {
			const bub = await startInstance({ DATABASE_URL: file });
			await setTimeout(wait);
			const unfinished = hasLog(bub);
			await bub.kill();
			// Otherwise this machine is too fast for the test to mean anything.
			expect(unfinished).toBe(true);
		}
		const bub = await startInstance({ DATABASE_URL: file });
		try {
			await expectUpdated(bub);
		} finally {
			await bub.stop();
		}
	}, 90_000);

	test('is counted again from the start if the counts get lost before the log is deleted', async () => {
		const file = await copyOf('lost.db');
		const first = await startInstance({ DATABASE_URL: file });
		await setTimeout(400);
		expect(hasLog(first)).toBe(true);
		await first.kill();
		for (const end of ['', '.wal']) await rm(`${file}-clicks${end}`, { force: true });

		const bub = await startInstance({ DATABASE_URL: file });
		try {
			await expectUpdated(bub);
		} finally {
			await bub.stop();
		}
	}, 90_000);

	test("is not taken for done because of another database's counts", async () => {
		// Counts that say their log is done, from an instance that never had one.
		const other = await startInstance({ DATABASE_URL: path.join(directory, 'other.db') });
		await updated(other);
		await other.inCounts('SELECT 1');
		await other.stop();
		const file = await copyOf('foreign.db');
		await copyFile(path.join(directory, 'other.db-clicks'), `${file}-clicks`);

		const bub = await startInstance({ DATABASE_URL: file });
		try {
			await expectUpdated(bub);
			expect(
				readdirSync(directory).filter((name) => /^foreign\.db-clicks\..*\.old$/.test(name))
			).toHaveLength(1);
		} finally {
			await bub.stop();
		}
	}, 90_000);

	test('is complete in a backup made in the middle, and in bub itself', async () => {
		const file = await copyOf('backed-up.db');
		const counts = `${file}-clicks`;
		const bub = await startInstance({ DATABASE_URL: file });
		const backup = path.join(directory, 'backup-of-update.db');
		try {
			// What the backup does, one step at a time, with a long wait where it is usually quick.
			await writeFile(`${counts}.request`, 'a backup');
			await expect.poll(() => existsSync(`${counts}.snapshot`), { timeout: 10_000 }).toBe(true);
			const [{ value: counted }] = await snapshotOf<{ value: number }>(
				`${counts}.snapshot`,
				"SELECT value::INTEGER AS value FROM progress WHERE name = 'log'"
			);
			// Otherwise this machine is too fast for the test to mean anything.
			expect(counted).toBeLessThan(CLICKS);
			await setTimeout(6000);
			// bub waits with the log, or the copy of the database would lack what the counts lack too.
			expect(bub.db.prepare('SELECT count(*) FROM click').pluck().get()).toBe(CLICKS);
			bub.db.prepare('VACUUM INTO ?').run(backup);
			const copy = new Database(backup);
			copy
				.prepare('INSERT INTO click_snapshot (part, data) VALUES (0, ?)')
				.run(await readFile(`${counts}.snapshot`));
			copy.close();
			await rm(`${counts}.request`);
			await expectUpdated(bub);
		} finally {
			await bub.stop();
		}

		const restored = await startInstance({ DATABASE_URL: backup });
		try {
			await expectUpdated(restored);
		} finally {
			await restored.stop();
		}
	}, 120_000);

	test('leaves out a link that is deleted in the middle, and nothing else', async () => {
		const file = await copyOf('deleted.db');
		const bub = await startInstance({ DATABASE_URL: file });
		try {
			await setTimeout(300);
			expect(hasLog(bub)).toBe(true);
			// What bub does when a link is deleted.
			bub.db.pragma('foreign_keys = ON');
			bub.db.transaction(() => {
				bub.db.prepare("DELETE FROM link WHERE id = 'link-4'").run();
				bub.db
					.prepare("INSERT INTO click_pending (kind, body) VALUES ('forget-links', ?)")
					.run(JSON.stringify(['link-4']));
			})();
			await updated(bub);
			expect(await counted(bub)).toEqual(expected.filter((count) => count.link_id !== 'link-4'));
		} finally {
			await bub.stop();
		}
	}, 90_000);

	test('keeps both its log and its counts if part of the log is gone already', async () => {
		const file = await copyOf('partly.db');
		const first = await startInstance({ DATABASE_URL: file });
		await setTimeout(400);
		expect(hasLog(first)).toBe(true);
		await first.kill();
		// As with a database that was copied while its log was being deleted, next to counts from
		// before that. What is gone from the log is only in the counts.
		const db = new Database(file);
		expect(db.prepare('DELETE FROM click WHERE id <= 500').run().changes).toBe(500);
		db.close();

		for (const round of [1, 2]) {
			const bub = await startInstance({ DATABASE_URL: file });
			try {
				await setTimeout(round === 1 ? 10_000 : 3000);
				expect(bub.db.prepare('SELECT count(*) FROM click').pluck().get()).toBe(CLICKS - 500);
				const [{ clicks }] = await bub.inCounts<{ clicks: number }>(
					'SELECT sum(clicks + bots)::INTEGER AS clicks FROM log_count'
				);
				expect(clicks).toBe(CLICKS);
			} finally {
				await bub.stop();
			}
		}
	}, 90_000);

	test('counts again if a click was counted at another time than the log says', async () => {
		const file = await copyOf('shifted.db');
		const first = await startInstance({ DATABASE_URL: file });
		await setTimeout(300);
		expect(hasLog(first)).toBe(true);
		await first.kill();
		// As if a mistake in bub had put one click of a link into the hour after its own, and another
		// into the hour before. Neither the number of clicks nor the sum of their hours gives it away.
		const instance = await DuckDBInstance.create(`${file}-clicks`);
		const connection = await instance.connect();
		const moved = await connection.runAndReadAll(`
			WITH two AS (
				SELECT rowid AS row, row_number() OVER (ORDER BY rowid) AS number FROM log_count
				WHERE link_id = (SELECT link_id FROM log_count LIMIT 1) AND clicks + bots = 1 LIMIT 2
			)
			UPDATE log_count SET hour = hour + CASE two.number WHEN 1 THEN 1 ELSE -1 END
			FROM two WHERE log_count.rowid = two.row RETURNING 1`);
		// Otherwise the test would mean nothing.
		expect(moved.getRows()).toHaveLength(2);
		connection.closeSync();
		instance.closeSync();

		const bub = await startInstance({ DATABASE_URL: file });
		try {
			// The log is still whole, so bub counts it again, which puts this right.
			await expectUpdated(bub);
		} finally {
			await bub.stop();
		}
	}, 90_000);

	test('counts again if not every click of the log was counted', async () => {
		const file = await copyOf('short.db');
		const first = await startInstance({ DATABASE_URL: file });
		await setTimeout(300);
		expect(hasLog(first)).toBe(true);
		await first.kill();
		// As if a mistake in bub had skipped the rest.
		const instance = await DuckDBInstance.create(`${file}-clicks`);
		const connection = await instance.connect();
		await connection.run(
			"UPDATE progress SET value = (SELECT value FROM progress WHERE name = 'log_end') WHERE name = 'log'"
		);
		connection.closeSync();
		instance.closeSync();

		const bub = await startInstance({ DATABASE_URL: file });
		try {
			// The log is still whole, so bub counts it again, which puts this right.
			await expectUpdated(bub);
		} finally {
			await bub.stop();
		}
	}, 90_000);
});
