import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { emailOf, startInstance, type Instance } from './support/instance.ts';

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

test('without a database it fails, and leaves nothing that looks like a backup', () => {
	const missing = path.join(directory, 'missing.db');
	const { status, stdout } = backUp(missing);
	expect(status).not.toBe(0);
	expect(stdout).toHaveLength(0);
	expect(existsSync(missing)).toBe(false);
});
