/**
 * The file with the click counts: opening it, and changing what is in it.
 *
 * It is a DuckDB file next to the database. DuckDB keeps each column on its own, so adding up
 * millions of clicks takes a moment whatever they are filtered by, and it does that outside the
 * thread that opens links.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, renameSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { DuckDBInstance, type DuckDBConnection, type DuckDBValue } from '@duckdb/node-api';
import { ANALYTICS_MEMORY_MB, DATABASE_URL } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { clickStore } from '#lib/server/db/schema.ts';

export const FILE = `${DATABASE_URL}-clicks`;

/** What is known about a click. Everything about the visitor is '' for a bot. */
export type Click = {
	organizationId: string;
	linkId: string;
	/** Counted from 1970, in UTC. */
	hour: number;
	hostname: string;
	path: string;
	site: string;
	browser: string;
	os: string;
	device: string;
	utmSource: string;
	utmMedium: string;
	utmCampaign: string;
	utmTerm: string;
	utmContent: string;
	/** Where the visitor was. Nothing finds that out yet, so all three are '', which means unknown. */
	country: string;
	region: string;
	city: string;
	bot: boolean;
};

/** The columns that describe a click, in the order of the tables, and where each comes from. */
const described = [
	['organization_id', 'organizationId'],
	['link_id', 'linkId'],
	['hostname', 'hostname'],
	['path', 'path'],
	['site', 'site'],
	['browser', 'browser'],
	['os', 'os'],
	['device', 'device'],
	['utm_source', 'utmSource'],
	['utm_medium', 'utmMedium'],
	['utm_campaign', 'utmCampaign'],
	['utm_term', 'utmTerm'],
	['utm_content', 'utmContent'],
	['country', 'country'],
	['region', 'region'],
	['city', 'city']
] as const satisfies [string, keyof Click][];

/**
 * `click_count` is what the pages show. `log_count` holds the clicks from before an update until
 * they are checked, which old-log.ts explains.
 */
export type CountTable = 'click_count' | 'log_count';

const COUNT_COLUMNS = `(
		${described.map(([column]) => `${column} VARCHAR NOT NULL,`).join('\n\t\t')}
		hour UINTEGER NOT NULL,
		clicks UINTEGER NOT NULL,
		bots UINTEGER NOT NULL
	)`;
const TABLES = `
	CREATE TABLE IF NOT EXISTS click_count ${COUNT_COLUMNS};
	CREATE TABLE IF NOT EXISTS log_count ${COUNT_COLUMNS};
	CREATE TABLE IF NOT EXISTS progress (name VARCHAR PRIMARY KEY, value UBIGINT NOT NULL);
	CREATE TABLE IF NOT EXISTS store (id VARCHAR NOT NULL);`;

/**
 * How far bub got with something. Saved in the same transaction as what it did, so that nothing
 * is counted twice if it stops in between.
 */
export type Step =
	/** The last entry of `click_pending` that was applied. */
	| 'pending'
	/** The last click of the log from before this file existed that was counted. */
	| 'log'
	/** The last click of that log, which is counted once this one is reached. */
	| 'log_end'
	/** 1 once the counts of the log were compared with it and are part of the others. */
	| 'log_checked'
	/** 1 if they didn't agree with it, which someone has to look at. */
	| 'log_incomplete';

let instance: DuckDBInstance;
/** The only connection that changes anything, one thing at a time. */
let writer: DuckDBConnection;
const steps = new Map<Step, number>();

export const step = (name: Step) => steps.get(name) ?? 0;
export const hasStep = (name: Step) => steps.has(name);

let turn: Promise<unknown> = Promise.resolve();
/**
 * Runs after everything that was asked for before. DuckDB takes one change at a time, and whoever
 * changes something often has to read what is there first, without anything changing in between.
 */
export function inTurn<Value>(work: () => Promise<Value>): Promise<Value> {
	const result = turn.then(work);
	turn = result.catch(() => {});
	return result;
}

/** Changes something. Only in a turn. */
export const change = (query: string, values?: DuckDBValue[]) => writer.run(query, values);

/** Reads with the connection that changes things, so that it sees its own transaction. */
export async function ask<Row extends unknown[]>(query: string): Promise<Row[]> {
	return (await writer.runAndReadAll(query)).getRows() as Row[];
}

/** Another connection, to read with while something else is being changed. */
export const connect = () => instance.connect();

/** Does all of the work or none of it, and remembers how far that got. Only in a turn. */
export async function transaction(
	work: () => Promise<unknown>,
	reached: Partial<Record<Step, number>>
) {
	const reachedSteps = Object.entries(reached) as [Step, number][];
	await writer.run('BEGIN');
	try {
		await work();
		for (const [name, value] of reachedSteps) {
			await writer.run(`INSERT OR REPLACE INTO progress VALUES ('${name}', ${value})`);
		}
		await writer.run('COMMIT');
	} catch (cause) {
		// Fails if DuckDB gave up on the transaction already, which says nothing about the cause.
		await writer.run('ROLLBACK').catch(() => {});
		throw cause;
	}
	for (const [name, value] of reachedSteps) steps.set(name, value);
}

/** A click that waited since before a column was added doesn't have it, which is as good as ''. */
const valueOf = (click: Click, field: (typeof described)[number][1]): string =>
	(click as Partial<Click>)[field] ?? '';

/** Adds clicks as one row for all that have everything in common. Only in a transaction. */
export async function addCounts(clicks: Click[], table: CountTable = 'click_count') {
	if (clicks.length === 0) return;
	const counts = new Map<string, { click: Click; clicks: number; bots: number }>();
	for (const click of clicks) {
		const key = `${click.hour}\n${described.map(([, field]) => valueOf(click, field)).join('\n')}`;
		let count = counts.get(key);
		if (!count) counts.set(key, (count = { click, clicks: 0, bots: 0 }));
		if (click.bot) count.bots++;
		else count.clicks++;
	}
	const appender = await writer.createAppender(table);
	for (const { click, clicks, bots } of counts.values()) {
		for (const [, field] of described) appender.appendVarchar(valueOf(click, field));
		appender.appendUInteger(click.hour);
		appender.appendUInteger(clicks);
		appender.appendUInteger(bots);
		appender.endRow();
	}
	appender.closeSync();
}

/** What DuckDB says about a file that isn't one of its own, or not a whole one. */
const DAMAGE = /not a valid DuckDB database file|corrupt|checksum|could not read enough bytes/i;
/** What it says if only the latest changes, which it keeps in a file of their own, can't be read. */
const CHANGES_DAMAGE = /replaying WAL/i;
/** What it says if another program has the file open. */
const LOCKED = /could not set lock on file/i;
/** How often bub tries again, every half second, if another program has the file open. */
const LOCK_TRIES = 10;

/** What went wrong, without the name of the file, which may contain any word. */
const messageOf = (cause: unknown) =>
	String((cause as Error)?.message ?? cause).replaceAll(FILE, '');

/** Whether an error means that the file is damaged, which doesn't get better by trying again. */
export const saysDamage = (cause: unknown) => DAMAGE.test(messageOf(cause));

/** Opens the file, and returns which database it says it belongs to, or null if it doesn't say. */
async function open(): Promise<string | null> {
	instance = await DuckDBInstance.create(FILE, {
		memory_limit: `${ANALYTICS_MEMORY_MB}MB`,
		// More would be faster with many millions of clicks, but each needs memory of its own.
		threads: '2'
	});
	writer = await instance.connect();
	try {
		await writer.run(TABLES);
		steps.clear();
		for (const [name, value] of await ask<[Step, number]>(
			'SELECT name, value::DOUBLE FROM progress'
		)) {
			steps.set(name, value);
		}
		const [store] = await ask<[string]>('SELECT id FROM store');
		return store?.[0] ?? null;
	} catch (cause) {
		// Or it stays open next to the one that is opened in its place.
		close();
		throw cause;
	}
}

function close() {
	writer.closeSync();
	instance.closeSync();
}

type Opened = { owner: string | null } | { damage: unknown };

/**
 * Opens the file, and tells one that is damaged from one that can't be opened for another reason.
 * Only the first may be replaced. Anything else fails, so that it never costs a file that is fine.
 */
async function openOrFindDamage(existed: boolean): Promise<Opened> {
	let changesAside = false;
	for (let tries = 0; ; tries++) {
		try {
			return { owner: await open() };
		} catch (cause) {
			const message = messageOf(cause);
			// Held by a backup for a moment, or by the bub that this one replaces. Anything that
			// lasts, like another bub on the same database, must not cost that one its counts. Asked
			// first, because this error also names the other program, in any words.
			if (LOCKED.test(message)) {
				if (tries >= LOCK_TRIES) throw cause;
				await setTimeout(500);
				continue;
			}
			if (!existed) throw cause;
			if (CHANGES_DAMAGE.test(message) && !changesAside && existsSync(`${FILE}.wal`)) {
				// Only the latest changes are in there, which a power cut can leave half written.
				// Everything before them is in the file itself and fine.
				changesAside = true;
				const aside = `${FILE}.${Date.now()}.old.wal`;
				renameSync(`${FILE}.wal`, aside);
				console.error(
					`The latest changes to the click counts can't be read, so the last clicks before ` +
						`bub stopped may be missing. They were moved to ${aside}.`,
					cause
				);
				continue;
			}
			if (!DAMAGE.test(message)) throw cause;
			return { damage: cause };
		}
	}
}

/** Moves a file that can't be used out of the way, where someone can still look at it. */
function setAside() {
	const aside = `${FILE}.${Date.now()}.old`;
	renameSync(FILE, aside);
	if (existsSync(`${FILE}.wal`)) renameSync(`${FILE}.wal`, `${aside}.wal`);
	return aside;
}

/**
 * Opens the file of this database when bub starts, or a new one if there is none that can be used.
 *
 * The file and the database carry the same random name. That is how bub notices a file that
 * belongs to another database, and one that got lost: the database only has the name once its file
 * was set up.
 */
export async function openCounts() {
	const name = db.select().from(clickStore).get()?.id ?? null;
	const existed = existsSync(FILE);
	const opened = await openOrFindDamage(existed);
	let owner = 'owner' in opened ? opened.owner : null;

	if ('damage' in opened || (existed && owner !== name)) {
		// Such as one left behind by a database that was deleted or replaced, or one that was cut
		// short. What it says is done isn't done for this database.
		if ('owner' in opened) close();
		const aside = setAside();
		if ('damage' in opened || owner === null) {
			console.error(
				`The click counts in ${FILE} can't be read. They were moved to ${aside}.`,
				'damage' in opened ? opened.damage : ''
			);
		} else {
			console.warn(
				`The clicks in ${FILE} belong to another database. They were moved to ${aside}.`
			);
		}
		await open();
		owner = null;
	}

	if (owner !== null) return;
	if (name !== null) {
		console.error(
			`The click counts of this database are gone from ${FILE}. bub starts counting anew. ` +
				'To get them back, restore a backup.'
		);
	}
	// The file first, so that it is never taken for this database's without saying so.
	const given = name ?? randomUUID();
	await writer.run('INSERT INTO store VALUES ($1)', [given]);
	await writer.run('CHECKPOINT');
	if (name === null) db.insert(clickStore).values({ id: given }).run();
}
