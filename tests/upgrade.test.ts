import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startInstance } from './support/instance.ts';

let directory: string;

beforeAll(async () => {
	directory = await mkdtemp(path.join(tmpdir(), 'bub-test-'));
});
afterAll(() => rm(directory, { recursive: true, maxRetries: 5, retryDelay: 100 }));

/** Creates a database the way bub did when it had only the first `count` migrations. */
async function databaseBefore(count: number): Promise<Database.Database> {
	const migrations = path.join(directory, 'drizzle');
	await cp('drizzle', migrations, { recursive: true });
	const journalFile = path.join(migrations, 'meta/_journal.json');
	const journal = JSON.parse(await readFile(journalFile, 'utf8')) as { entries: unknown[] };
	journal.entries.length = count;
	await writeFile(journalFile, JSON.stringify(journal));

	const db = new Database(path.join(directory, 'bub.db'));
	migrate(drizzle(db), { migrationsFolder: migrations });
	return db;
}

test('clicks from before bots were recognized are sorted and counted when bub starts', async () => {
	const old = await databaseBefore(5);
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

	const bub = await startInstance({ DATABASE_URL: path.join(directory, 'bub.db') });
	try {
		expect(bub.db.prepare('SELECT user_agent, bot FROM click ORDER BY id').raw().all()).toEqual([
			[browser, 0],
			[bot, 1],
			[null, 1],
			[browser, 0],
			[browser, 0]
		]);
		expect(bub.db.prepare('SELECT * FROM click_count ORDER BY day').all()).toEqual([
			{
				link_id: 'link',
				day: 0,
				hostname: 'go.localhost',
				path: 'menu',
				site: 'example.org',
				clicks: 2
			},
			{ link_id: 'link', day: 1, hostname: 'go.localhost', path: 'menu', site: '', clicks: 1 }
		]);
	} finally {
		await bub.stop();
	}
});
