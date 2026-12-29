/**
 * Tells where a visitor is by their IP address, with a database that bub downloads itself.
 *
 * It lies next to bub's own database and can always be downloaded again, so it isn't part of
 * backups. Until it is there, and whenever something is wrong with it, locations are unknown and
 * links work as usual.
 */
import { createWriteStream, existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { setTimeout } from 'node:timers';
import { createGunzip } from 'node:zlib';
import { DATABASE_URL } from '$app/env/private';
import type { LocationSource } from '#lib/location-sources.ts';
import { DAY, HOUR } from '#lib/server/click-retention.ts';
import { seal, unseal } from '#lib/server/sealed.ts';
import { getSettings, saveSettings } from '#lib/server/settings.ts';
import { LocationFile, unknownLocation, type Location } from './locations/file.ts';
import { fromTar } from './locations/tar.ts';

export { unknownLocation } from './locations/file.ts';

const FILE = `${DATABASE_URL}-locations`;
const NEW_FILE = `${FILE}.new`;

/**
 * How often bub looks for a newer database, and how soon again after a failure. Each further one
 * doubles that, up to the usual time, because every try can download all of it.
 */
const INTERVAL = 6 * HOUR;
const RETRY = HOUR / 6;
/** For about 60 MB, also over a slow connection. */
const TIMEOUT = HOUR / 2;
/** What has to be free on the disk: enough for a new database, and some for everything else. */
const SPACE = 250e6;
/** MaxMind makes a new one twice a week. */
const MAXMIND_AGE = 4 * DAY;
/** Its license wants old ones to be deleted within 30 days, also if there is no way to replace them. */
const MAXMIND_LIMIT = 30 * DAY;
const MAXMIND_URL =
	'https://download.maxmind.com/geoip/databases/GeoLite2-City/download?suffix=tar.gz';

type Source = Exclude<LocationSource, 'none'>;
export type MaxmindAccount = { accountId: string; licenseKey: string };

let file: LocationFile | null = null;
let problem: string | null = null;
/** How many tries failed in a row. */
let failures = 0;
let timer: NodeJS.Timeout | undefined;
let nextTry: Date | null = null;
let stopped = false;
let failing = false;

/** Whose database is in use, which can still be the one from before the source was changed. */
const sourceOf = ({ type }: LocationFile): Source => (type.startsWith('DBIP') ? 'dbip' : 'maxmind');

/** Where an address is. Never fails, because links have to work without it too. */
export function locationOf(address: string): Location {
	if (!file) return unknownLocation;
	try {
		const location = file.find(address);
		failing = false;
		return location;
	} catch (cause) {
		// Only once, or it fills the logs.
		if (!failing) console.error('Locations of visitors could not be looked up.', cause);
		failing = true;
		return unknownLocation;
	}
}

/** Who has to be credited where locations are shown, or null if they aren't. */
export function shownLocations(): Source | null {
	const { locationSource } = getSettings();
	if (locationSource === 'none') return null;
	return file ? sourceOf(file) : locationSource;
}

/** For the administrator. */
export const locationStatus = () => ({
	inUse: file && { source: sourceOf(file), builtAt: file.builtAt },
	problem,
	/** Null while bub is trying right now. */
	nextTry
});

/** Uses what was downloaded earlier, and keeps it up to date from then on. Doesn't wait for that. */
export function startLocations() {
	rmSync(NEW_FILE, { force: true });
	if (existsSync(FILE)) {
		try {
			file = new LocationFile(FILE);
		} catch (cause) {
			console.warn(`${FILE} can't be read. bub downloads it again.`, cause);
		}
	}
	// A download would keep bub from stopping until it is done.
	process.once('sveltekit:shutdown', () => {
		stopped = true;
		clearTimeout(timer);
		running.abort();
	});
	void updateLocations();
}

/** The only timer there is, so that it always follows from how the latest try went. */
function schedule() {
	if (stopped) return;
	const delay = failures > 0 ? Math.min(RETRY * 2 ** (failures - 1), INTERVAL) : INTERVAL;
	nextTry = new Date(Date.now() + delay);
	timer = setTimeout(() => void updateLocations(), delay).unref();
}

let queue = Promise.resolve();
let running = new AbortController();

/**
 * Applies the settings: gets a database if a newer one is due, or removes it if locations are off.
 * Ends a download that was under way, which the settings may no longer ask for. Tries again later by
 * itself.
 */
export function updateLocations(): Promise<void> {
	clearTimeout(timer);
	nextTry = null;
	running.abort();
	const { signal } = (running = new AbortController());
	queue = queue.then(async () => {
		if (signal.aborted) return;
		try {
			await update(signal);
			problem = null;
			failures = 0;
		} catch (cause) {
			if (signal.aborted) return;
			problem = cause instanceof Problem ? cause.message : 'The download failed.';
			failures++;
			deleteOutdated();
			console.error('The database with locations could not be downloaded; bub retries.', cause);
		} finally {
			rmSync(NEW_FILE, { force: true });
			// Otherwise a newer call is next, which does this.
			if (!signal.aborted) schedule();
		}
	});
	return queue;
}

/** Without a newer one, no locations are better than breaking the license. */
function deleteOutdated() {
	if (!file || sourceOf(file) !== 'maxmind') return;
	if (Date.now() - statSync(FILE).mtimeMs < MAXMIND_LIMIT) return;
	remove();
	console.warn('The MaxMind database is too old to be used any longer. bub deleted it.');
}

function remove() {
	file?.close();
	file = null;
	rmSync(FILE, { force: true });
}

/** Something that the administrator can do something about. */
class Problem extends Error {}

async function update(signal: AbortSignal) {
	const source = getSettings().locationSource;
	if (source === 'none') {
		remove();
		return;
	}

	const current = file && sourceOf(file) === source ? file : null;
	const limit = AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]);
	const body = await (source === 'dbip' ? openDbip(current, limit) : openMaxmind(current, limit));
	if (!body) return;
	const { bavail, bsize } = await statfs(path.dirname(FILE));
	if (bavail * bsize < SPACE) {
		await body.cancel();
		throw new Problem('The database needs 250 MB of free disk space.');
	}
	const packed = Readable.fromWeb(body as ReadableStream<Uint8Array>);
	const target = createWriteStream(NEW_FILE);
	// Straight to the disk, because it is larger than everything else that bub keeps in memory.
	if (source === 'dbip') await pipeline(packed, createGunzip(), target, { signal: limit });
	else await pipeline(packed, createGunzip(), fromTar('.mmdb'), target, { signal: limit });

	signal.throwIfAborted();
	const fresh = new LocationFile(NEW_FILE);
	const from = sourceOf(fresh);
	fresh.close();
	if (from !== source) throw new Error(`Got a database called ${fresh.type}`);

	// All at once, so that no click comes in between.
	file?.close();
	file = null;
	renameSync(NEW_FILE, FILE);
	file = new LocationFile(FILE);
	console.log(
		`Locations now come from ${file.type} of ${file.builtAt.toISOString().slice(0, 10)}.`
	);
}

/** A month, such as 2026-12. */
const monthOf = (date: Date) => date.toISOString().slice(0, 7);

/** The database of this month, or of the last one while this month's isn't out yet. */
async function openDbip(current: LocationFile | null, signal: AbortSignal) {
	const now = new Date();
	const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1));
	for (const month of [now, last].map(monthOf)) {
		if (current && monthOf(current.builtAt) >= month) return null;
		const url = `https://download.db-ip.com/free/dbip-city-lite-${month}.mmdb.gz`;
		const response = await fetch(url, { signal });
		if (response.ok) return response.body;
		await response.body?.cancel();
		if (response.status !== 404) throw new Error(`DB-IP answered with ${response.status}`);
	}
	throw new Error('DB-IP has no database of this month or the last');
}

async function openMaxmind(current: LocationFile | null, signal: AbortSignal) {
	if (current && Date.now() - statSync(FILE).mtimeMs < MAXMIND_AGE) return null;
	const account = await getMaxmindAccount();
	if (!account) throw new Problem('Enter the MaxMind account ID and license key again.');
	// Leads to another host, which `fetch` doesn't send the key to.
	const response = await fetch(MAXMIND_URL, { headers: authorize(account), signal });
	if (response.ok) return response.body;
	await response.body?.cancel();
	if (response.status === 401) throw new Problem(WRONG_KEY);
	throw new Error(`MaxMind answered with ${response.status}`);
}

const WRONG_KEY = "MaxMind doesn't accept this account ID and license key.";

const authorize = ({ accountId, licenseKey }: MaxmindAccount) => ({
	authorization: `Basic ${Buffer.from(`${accountId}:${licenseKey}`).toString('base64')}`
});

export const getMaxmindAccount = () =>
	unseal<MaxmindAccount>(getSettings().maxmind, 'The MaxMind account');

/** Asks MaxMind whether it accepts an account, and says what is wrong if it doesn't. */
export async function checkMaxmindAccount(account: MaxmindAccount): Promise<string | null> {
	try {
		// Doesn't count as a download.
		const { status } = await fetch(MAXMIND_URL, {
			method: 'HEAD',
			headers: authorize(account),
			redirect: 'manual',
			signal: AbortSignal.timeout(10_000)
		});
		if (status === 401) return WRONG_KEY;
		return status < 400 ? null : `MaxMind answered with an error (${status}). Try again later.`;
	} catch {
		return "MaxMind can't be reached. Try again later.";
	}
}

/** Saves where locations come from, and gets the database in the background. */
export async function saveLocationSource(source: LocationSource, account: MaxmindAccount | null) {
	saveSettings({ locationSource: source, maxmind: account && (await seal(account)) });
	// What went wrong before may be just what this fixes.
	failures = 0;
	void updateLocations();
}
