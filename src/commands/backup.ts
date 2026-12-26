/**
 * Writes a copy of the database to standard output, also while bub is running:
 * node backup.ts > bub-backup.db
 */
import { createReadStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import Database from 'better-sqlite3';

const { DATABASE_URL } = process.env;
if (!DATABASE_URL) stop('Set DATABASE_URL to the same value bub uses.');
if (process.stdout.isTTY) stop('Send the backup to a file: node backup.ts > bub-backup.db');

const directory = await mkdtemp(path.join(tmpdir(), 'bub-backup-'));
try {
	const copy = path.join(directory, 'bub.db');
	const db = new Database(DATABASE_URL, { fileMustExist: true });
	// Unlike copying the file, this includes changes that are still in the write-ahead log.
	db.prepare('VACUUM INTO ?').run(copy);
	db.close();
	await pipeline(createReadStream(copy), process.stdout, { end: false });
} finally {
	await rm(directory, { recursive: true });
}

function stop(message: string): never {
	console.error(message);
	process.exit(1);
}
