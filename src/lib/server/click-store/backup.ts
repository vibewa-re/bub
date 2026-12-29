/**
 * bub's part in a backup, which src/commands/backup.ts makes.
 *
 * Only bub can read the file with the counts while it runs. So a backup asks for a copy by putting
 * a request next to it, and gets the copy as a snapshot. From then until the request is gone, bub
 * changes nothing that the backup copies: not the counts, and not what waits in the database to be
 * counted. That way the two copies fit together, with every click in exactly one of them.
 *
 * The backup stores the snapshot inside its copy of the database. bub puts it back in its place
 * when it starts with such a database.
 */
import { execFile } from 'node:child_process';
import {
	closeSync,
	fsyncSync,
	openSync,
	readFileSync,
	readdirSync,
	renameSync,
	rmSync,
	watch,
	writeSync
} from 'node:fs';
import { rename } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { clickSnapshot } from '#lib/server/db/schema.ts';
import { change, FILE, inTurn } from './file.ts';

const REQUEST = `${FILE}.request`;
const SNAPSHOT = `${FILE}.snapshot`;
/** How long a backup may take, in milliseconds, before bub carries on without it. */
const LONGEST = 600_000;

let waiting = false;
let waitingSince = 0;
/** What the request said that the snapshot was made for. Each backup writes something else. */
let answered = '';

/** What the request of a backup says, or null without one. */
function request(): string | null {
	try {
		// Empty while it is being written.
		return readFileSync(REQUEST, 'utf8') || null;
	} catch {
		return null;
	}
}

/**
 * Whether a backup has its snapshot and isn't done yet. Nothing it copies may change meanwhile.
 * It is done once it took its request away, or once another backup put its own there.
 */
export function backupRunning(): boolean {
	if (!waiting) return false;
	const expired = Date.now() - waitingSince > LONGEST;
	if (request() === answered && !expired) return true;
	if (expired) rmSync(REQUEST, { force: true });
	rmSync(SNAPSHOT, { force: true });
	waiting = false;
	return false;
}

/**
 * Hands a snapshot to a backup that asked for one. `moveClicks` counts what waits in the database
 * first, so that the snapshot is as recent as it can be.
 */
export async function answerBackup(moveClicks: () => Promise<void>) {
	const asked = request();
	if (backupRunning() || asked === null || asked === answered) return;
	answered = asked;
	try {
		await inTurn(async () => {
			await moveClicks();
			waiting = true;
			waitingSince = Date.now();
			// The file is only complete on its own after this.
			await change('CHECKPOINT');
			// By another program: when a program closes a file, the locks it holds on that file are
			// gone, and DuckDB's is what keeps a second bub or a backup from opening the counts.
			await promisify(execFile)(process.execPath, [
				'-e',
				"require('node:fs').copyFileSync(process.argv[1], process.argv[2])",
				FILE,
				`${SNAPSHOT}.part`
			]);
			await rename(`${SNAPSHOT}.part`, SNAPSHOT);
		});
	} catch (cause) {
		// So that the next round tries again.
		answered = '';
		waiting = false;
		rmSync(`${SNAPSHOT}.part`, { force: true });
		throw cause;
	}
}

/**
 * Calls `onRequest` when a backup asks, so that it doesn't have to wait for the next round. That
 * round is the fallback, such as when the machine watches too many files already.
 */
export function watchForBackups(onRequest: () => void) {
	try {
		const watcher = watch(path.dirname(FILE), (_, name) => {
			if (name === path.basename(REQUEST)) onRequest();
		});
		watcher.on('error', () => watcher.close());
		watcher.unref();
	} catch {
		// The fallback does it.
	}
}

/**
 * Removes what a backup left behind that was interrupted. Only once the file is open, which makes
 * it this bub's alone. Before, these could belong to a backup that another bub is answering.
 */
export function removeLeftovers() {
	const directory = path.dirname(FILE);
	const name = path.basename(REQUEST);
	for (const file of readdirSync(directory)) {
		// Also what a backup writes its request to before it puts it in place.
		if (file === name || file.startsWith(`${name}.`)) {
			rmSync(path.join(directory, file), { force: true });
		}
	}
	for (const left of [SNAPSHOT, `${SNAPSHOT}.part`]) rmSync(left, { force: true });
}

/** Puts the counts of a restored backup back in their place. Before the file is opened. */
export function restoreSnapshot() {
	const parts = db
		.select({ part: clickSnapshot.part })
		.from(clickSnapshot)
		.orderBy(asc(clickSnapshot.part))
		.all();
	if (parts.length === 0) return;
	console.log('Restoring the click counts from the backup.');
	const restored = `${FILE}.restored`;
	const file = openSync(restored, 'w');
	// One at a time, because together they can be larger than the memory.
	for (const { part } of parts) {
		const { data } = db.select().from(clickSnapshot).where(eq(clickSnapshot.part, part)).get()!;
		// A write can stop short without failing, as on a full disk. The next one then fails,
		// which keeps the backup's copy in the database for another try.
		for (let written = 0; written < data.length;) {
			written += writeSync(file, data, written);
		}
	}
	// On the disk before its only other copy is deleted.
	fsyncSync(file);
	closeSync(file);
	rmSync(`${FILE}.wal`, { force: true });
	renameSync(restored, FILE);
	db.delete(clickSnapshot).run();
}
