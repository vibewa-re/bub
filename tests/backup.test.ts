import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DuckDBInstance } from '@duckdb/node-api';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { statOf, tableOf } from './support/analytics.ts';
import { emailOf, PASSWORD, startInstance, type Instance } from './support/instance.ts';

let bub: Instance;
let directory: string;

beforeAll(async () => {
	bub = await startInstance();
	directory = await mkdtemp(path.join(tmpdir(), 'bub-test-'));
});
afterAll(async () => {
	await bub.stop();
	await rm(directory, { recursive: true });
});

const backUp = (file: string) =>
	spawnSync(process.execPath, ['src/commands/backup.ts'], {
		env: { ...process.env, DATABASE_URL: file },
		maxBuffer: 64 * 1024 * 1024
	});

test('a backup made while bub runs has everything up to that moment', async () => {
	const ada = await bub.signUp('Ada');
	await bub.createOrganization(ada, 'Winter Market');

	const { status, stdout, stderr } = backUp(bub.db.name);
	expect(stderr.toString()).toBe('');
	expect(status).toBe(0);
	await bub.signUp('Late');

	const file = path.join(directory, 'backup.db');
	await writeFile(file, stdout);
	const copy = new Database(file, { readonly: true });
	expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
	expect(copy.prepare('SELECT email FROM user').pluck().all()).toEqual([emailOf('Ada')]);
	expect(copy.prepare('SELECT name FROM organization').pluck().all()).toEqual(['Winter Market']);
	copy.close();
	expect(await ada.isSignedIn()).toBe(true);
});

test('a backup has the click counts, which come back when bub starts with it', async () => {
	const ada = bub.visitor();
	await ada.submit('/login', { email: emailOf('Ada'), password: PASSWORD });
	const added = await ada.submit('/o/winter-market/domains', { hostname: 'go.localhost' });
	await ada.submit('/o/winter-market/links/new', {
		domain: added.location!.split('/').pop()!,
		destination: 'https://example.com/',
		path: '/menu'
	});
	await bub.open('go.localhost', '/menu');
	await bub.open('go.localhost', '/menu', { referrer: 'https://example.org/' });
	const analytics = '/o/winter-market/analytics?period=all';
	expect(statOf((await ada.get(analytics)).body, 'Clicks')).toBe('2');

	const { status, stdout, stderr } = backUp(bub.db.name);
	expect(stderr.toString()).toBe('');
	expect(status).toBe(0);
	// Clicks are counted again right after it.
	await bub.open('go.localhost', '/menu');
	expect(statOf((await ada.get(analytics)).body, 'Clicks')).toBe('3');

	const file = path.join(directory, 'restored.db');
	await writeFile(file, stdout);
	// Whatever is left of the counts from before is replaced.
	await writeFile(`${file}-clicks`, 'not what the backup had');
	const restored = await startInstance({ DATABASE_URL: file });
	try {
		const visitor = restored.visitor();
		await visitor.submit('/login', { email: emailOf('Ada'), password: PASSWORD });
		const { body } = await visitor.get(analytics);
		expect(statOf(body, 'Clicks')).toBe('2');
		expect(tableOf(body, 'Came from')).toEqual(['Direct or unknown: 1', 'example.org: 1']);
		expect(restored.db.prepare('SELECT count(*) FROM click_snapshot').pluck().get()).toBe(0);
		await restored.open('go.localhost', '/menu');
		expect(statOf((await visitor.get(analytics)).body, 'Clicks')).toBe('3');
	} finally {
		await restored.stop();
	}
});

test('a backup made while bub is stopped has the click counts too', async () => {
	const stopped = await startInstance({ DATABASE_URL: path.join(directory, 'stopped.db') });
	const ada = await stopped.signUp('Ada');
	await stopped.createOrganization(ada, 'Winter Market');
	const added = await ada.submit('/o/winter-market/domains', { hostname: 'go.localhost' });
	await ada.submit('/o/winter-market/links/new', {
		domain: added.location!.split('/').pop()!,
		destination: 'https://example.com/',
		path: '/menu'
	});
	await stopped.open('go.localhost', '/menu');
	expect(statOf((await ada.get('/o/winter-market/analytics')).body, 'Clicks')).toBe('1');
	await stopped.stop();

	const { status, stdout } = backUp(path.join(directory, 'stopped.db'));
	expect(status).toBe(0);
	const file = path.join(directory, 'from-stopped.db');
	await writeFile(file, stdout);
	const restored = await startInstance({ DATABASE_URL: file });
	try {
		const visitor = restored.visitor();
		await visitor.submit('/login', { email: emailOf('Ada'), password: PASSWORD });
		expect(statOf((await visitor.get('/o/winter-market/analytics')).body, 'Clicks')).toBe('1');
	} finally {
		await restored.stop();
	}
});

/** A backup that doesn't hold up the test while it runs. */
function startBackup(file: string) {
	const child = spawn(process.execPath, ['src/commands/backup.ts'], {
		env: { ...process.env, DATABASE_URL: file },
		stdio: ['ignore', 'pipe', 'pipe']
	});
	const chunks: Buffer[] = [];
	child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
	const done = once(child, 'exit').then(([status]) => ({
		status: status as number | null,
		stdout: Buffer.concat(chunks)
	}));
	return { child, done };
}

test('backups at the same time, while links are opened, each fit together', async () => {
	const ada = bub.visitor();
	await ada.submit('/login', { email: emailOf('Ada'), password: PASSWORD });
	const domain = bub.db.prepare('SELECT id FROM domain').pluck().get() as string;
	// With a limit, so that bub notes how often it was opened next to the click itself.
	const form = { domain, destination: 'https://example.com/', path: '/busy', maxUses: '100000' };
	expect((await ada.submit('/o/winter-market/links/new', form)).status).toBe(303);

	let busy = true;
	const opening = (async () => {
		while (busy) await bub.open('go.localhost', '/busy');
	})();
	const backups: Awaited<ReturnType<typeof startBackup>['done']>[] = [];
	try {
		for (let round = 0; round < 2; round++) {
			backups.push(...(await Promise.all([1, 2, 3].map(() => startBackup(bub.db.name).done))));
		}
	} finally {
		busy = false;
		await opening;
	}

	for (const [number, { status, stdout }] of backups.entries()) {
		expect(status).toBe(0);
		const file = path.join(directory, `together-${number}.db`);
		await writeFile(file, stdout);
		const copy = new Database(file, { readonly: true });
		expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
		const parts = copy.prepare('SELECT data FROM click_snapshot ORDER BY part').pluck().all();
		const uses = copy
			.prepare(
				"SELECT uses FROM link WHERE destination = 'https://example.com/' AND max_uses = 100000"
			)
			.pluck()
			.get();
		const waiting = copy
			.prepare(
				'SELECT count(*) FROM click_pending WHERE kind = \'click\' AND body LIKE \'%"path":"busy"%\''
			)
			.pluck()
			.get() as number;
		copy.close();
		const counts = path.join(directory, `together-${number}-clicks`);
		await writeFile(counts, Buffer.concat(parts as Buffer[]));
		const instance = await DuckDBInstance.create(counts, { access_mode: 'READ_ONLY' });
		const connection = await instance.connect();
		const [[counted]] = (
			await connection.runAndReadAll(
				"SELECT coalesce(sum(clicks), 0)::INTEGER FROM click_count WHERE path = 'busy'"
			)
		).getRows() as [[number]];
		connection.closeSync();
		instance.closeSync();
		// Every click is either counted or waiting to be, in the copies of the same moment.
		expect(counted + waiting).toBe(uses);
	}
	expect(backups.at(-1)!.stdout.length).toBeGreaterThan(0);
	expect(existsSync(`${bub.db.name}-clicks.request`)).toBe(false);
	expect(existsSync(`${bub.db.name}-clicks.snapshot`)).toBe(false);
}, 60_000);

test('after a backup, no other program can open the counts while bub runs', async () => {
	expect(backUp(bub.db.name).status).toBe(0);
	await expect(DuckDBInstance.create(`${bub.db.name}-clicks`)).rejects.toThrow(/lock/i);
});

test('a backup that is stopped takes its request with it, so that clicks are counted on', async () => {
	// bub isn't there to answer, so the backup waits with its request in place.
	const file = path.join(directory, 'stopped.db');
	const { child, done } = startBackup(file);
	await expect.poll(() => existsSync(`${file}-clicks.request`), { timeout: 5000 }).toBe(true);
	child.kill('SIGTERM');
	const { status, stdout } = await done;
	expect(status).not.toBe(0);
	expect(stdout).toHaveLength(0);
	expect(existsSync(`${file}-clicks.request`)).toBe(false);
});

test('without a database it fails, and leaves nothing that looks like a backup', () => {
	const missing = path.join(directory, 'missing.db');
	const { status, stdout } = backUp(missing);
	expect(status).not.toBe(0);
	expect(stdout).toHaveLength(0);
	expect(existsSync(missing)).toBe(false);
});
