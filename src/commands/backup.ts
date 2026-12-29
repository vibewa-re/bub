/**
 * Writes a copy of the database to standard output, also while bub is running:
 * node backup.ts > bub-backup.db
 */
import { randomUUID } from 'node:crypto';
import {
	createReadStream,
	existsSync,
	linkSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { copyFile, mkdtemp, open, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout } from 'node:timers/promises';
import { DuckDBInstance } from '@duckdb/node-api';
import Database from 'better-sqlite3';

const { DATABASE_URL } = process.env;
if (!DATABASE_URL) stop('Set DATABASE_URL to the same value bub uses.');
if (process.stdout.isTTY) stop('Send the backup to a file: node backup.ts > bub-backup.db');

/** The click counts. src/lib/server/click-store/backup.ts is bub's side of this. */
const counts = `${DATABASE_URL}-clicks`;
const request = `${counts}.request`;
const snapshot = `${counts}.snapshot`;
/** Large enough to be quick, small enough for SQLite to take as one value. */
const PART = 4 * 1024 * 1024;

/** How long bub waits for a backup, in milliseconds, before it counts clicks again without it. */
const LONGEST = 600_000;
/** What this backup puts into its request, to tell it from another's. */
const token = randomUUID();
let asked = false;

const directory = await mkdtemp(path.join(tmpdir(), 'bub-backup-'));
/** bub counts no clicks while the request is there, so it must not stay when this is stopped. */
function release() {
	if (!asked || requestOf() !== token) return;
	// The copy first: once the request is gone, another backup may put its own there, and must
	// not find a copy that was made for this one.
	rmSync(snapshot, { force: true });
	rmSync(request, { force: true });
}
function tidy() {
	release();
	rmSync(`${request}.${token}`, { force: true });
	rmSync(directory, { recursive: true, force: true });
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
	process.on(signal, () => {
		tidy();
		process.exit(1);
	});
}

try {
	const db = new Database(DATABASE_URL, { fileMustExist: true });
	// The counts first. A running bub stops changing them from when it hands out its copy until
	// the request is gone, so the clicks that wait in the database are exactly those the copy lacks.
	const countsCopy = existsSync(counts) ? await copyOfCounts() : null;
	const copy = path.join(directory, 'bub.db');
	// Unlike copying the file, this includes changes that are still in the write-ahead log.
	db.prepare('VACUUM INTO ?').run(copy);
	db.close();
	if (countsCopy) await putInto(copy, countsCopy);

	// bub stops waiting after a while, and what it counted since then is in neither copy.
	if (asked && requestOf() !== token) {
		throw new Error('The backup took too long to fit together. Try again.');
	}
	release();
	asked = false;
	await pipeline(createReadStream(copy), process.stdout, { end: false });
} finally {
	tidy();
}

/** Asks bub for a copy of the counts, or makes one if bub isn't running. Returns where it is. */
async function copyOfCounts(): Promise<string> {
	await ask();
	const own = path.join(directory, 'clicks');
	for (let waited = 0; !existsSync(snapshot); waited += 100) {
		// By now it would have answered, unless it isn't running. Only then can they be opened here.
		if (waited >= 6000 && (await copyStopped(own))) return own;
		if (waited > 60_000) throw new Error('bub did not hand out the click counts.');
		await setTimeout(100);
	}
	return snapshot;
}

/** Puts the counts into the copy of the database, in parts, so that a backup is a single file. */
async function putInto(copy: string, countsCopy: string) {
	const backup = new Database(copy);
	const add = backup.prepare('INSERT INTO click_snapshot (part, data) VALUES (?, ?)');
	const file = await open(countsCopy);
	for (let part = 0; ; part++) {
		const { bytesRead, buffer } = await file.read(Buffer.alloc(PART), 0, PART);
		if (bytesRead === 0) break;
		add.run(part, buffer.subarray(0, bytesRead));
	}
	await file.close();
	backup.close();
}

function requestOf(): string | null {
	try {
		return readFileSync(request, 'utf8');
	} catch {
		return null;
	}
}

/** Puts the request in place. One backup at a time, because bub hands out one copy at a time. */
async function ask() {
	for (let waited = 0; ; waited += 500) {
		// Before it is there, so that it is taken away again whenever this is stopped.
		asked = true;
		const written = `${request}.${token}`;
		try {
			// Under another name first, so that it never exists without saying whose it is. Without
			// a pause in between, in which this could be stopped and leave the request behind.
			writeFileSync(written, token);
			try {
				linkSync(written, request);
			} catch (cause) {
				// Not every disk can give a file a second name.
				const { code } = cause as NodeJS.ErrnoException;
				if (code !== 'EPERM' && code !== 'ENOTSUP' && code !== 'ENOSYS') throw cause;
				writeFileSync(request, token, { flag: 'wx' });
			}
			return;
		} catch (cause) {
			if ((cause as NodeJS.ErrnoException).code !== 'EEXIST') throw cause;
		} finally {
			rmSync(written, { force: true });
		}
		// Left behind by a backup that was cut off. bub has stopped waiting for it by now.
		const age = await stat(request).then(
			({ mtimeMs }) => Date.now() - mtimeMs,
			() => 0
		);
		if (age > LONGEST) await rm(request, { force: true });
		else if (waited > LONGEST) throw new Error('Another backup is still running.');
		else await setTimeout(500);
	}
}

/** Copies the counts if bub isn't running, which is the only time another program can open them. */
async function copyStopped(to: string): Promise<boolean> {
	try {
		const instance = await DuckDBInstance.create(counts);
		// The file is only complete on its own after this.
		const connection = await instance.connect();
		await connection.run('CHECKPOINT');
		connection.closeSync();
		instance.closeSync();
	} catch {
		return false;
	}
	await copyFile(counts, to);
	return true;
}

function stop(message: string): never {
	console.error(message);
	process.exit(1);
}
