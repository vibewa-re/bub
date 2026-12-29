/**
 * The way of a click into the counts.
 *
 * DuckDB is slow at storing single rows, and opening a link must not wait for it. So every click
 * goes into the table `click_pending` of the database first, in the same transaction as whatever
 * else opening the link changes. From there the clicks move into the counts, many at a time, within
 * seconds. Deletions take the same way, so that they apply in the order things happened.
 *
 * The counts remember the last entry they took. So an entry is counted exactly once, even if bub
 * stops between counting it and taking it off the list.
 */
import { listValue } from '@duckdb/node-api';
import { and, asc, gt, lte, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { clickPending } from '#lib/server/db/schema.ts';
import { backupRunning } from './backup.ts';
import {
	addCounts,
	change,
	inTurn,
	step,
	transaction,
	type Click,
	type CountTable
} from './file.ts';

/** How many entries move at once. Reading them holds up links for a few milliseconds. */
const BATCH = 5000;

/** Has to be called in the transaction that stores a click. */
export function countClick(click: Click) {
	db.insert(clickPending)
		.values({ kind: 'click', body: JSON.stringify(click) })
		.run();
}

/** Has to be called in the transaction that deletes these links. */
export function forgetLinks(linkIds: string[]) {
	if (linkIds.length === 0) return;
	db.insert(clickPending)
		.values({ kind: 'forget-links', body: JSON.stringify(linkIds) })
		.run();
}

/** Has to be called in the transaction that deletes an organization. */
export function forgetOrganization(organizationId: string) {
	db.insert(clickPending).values({ kind: 'forget-organization', body: organizationId }).run();
}

const lastWaiting = () =>
	db
		.select({ id: sql<number>`coalesce(max(${clickPending.id}), 0)` })
		.from(clickPending)
		.get()!.id;

/** Gets the list ready when bub starts. */
export function prepareQueue() {
	// Counted, but bub stopped before it could take them off the list.
	clearCounted();
	// The database can be older than the counts, after a power cut or when a copy of it was put
	// back. What it adds from now on must not get a number that the counts take for done.
	db.run(sql`INSERT INTO sqlite_sequence (name, seq) SELECT 'click_pending', 0
		WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'click_pending')`);
	db.run(
		sql`UPDATE sqlite_sequence SET seq = ${step('pending')} WHERE name = 'click_pending' AND seq < ${step('pending')}`
	);
}

/**
 * Counts what waits, in the order it happened. Only in a turn, and not during a backup.
 *
 * Only up to what waited when this was asked for, or it wouldn't end while links are being opened
 * all the time.
 */
export async function movePending(until = lastWaiting()) {
	clearCounted();
	while (!backupRunning() && step('pending') < until) {
		const entries = db
			.select()
			.from(clickPending)
			// Never those that were counted, even if taking them off the list failed.
			.where(and(gt(clickPending.id, step('pending')), lte(clickPending.id, until)))
			.orderBy(asc(clickPending.id))
			.limit(BATCH)
			.all();
		const last = entries.at(-1);
		if (!last) return;
		await transaction(() => apply(entries), { pending: last.id });
		clearCounted();
	}
}

/** Makes sure that what is read next includes everything that was clicked until now. */
export async function upToDate() {
	const until = lastWaiting();
	if (step('pending') < until) await inTurn(() => movePending(until));
}

async function apply(entries: (typeof clickPending.$inferSelect)[]) {
	let clicks: Click[] = [];
	for (const { kind, body } of entries) {
		if (kind === 'click') {
			clicks.push(JSON.parse(body) as Click);
			continue;
		}
		// Deleting only applies to the clicks from before.
		await addCounts(clicks);
		clicks = [];
		for (const table of ['click_count', 'log_count'] satisfies CountTable[]) {
			if (kind === 'forget-links') {
				await change(`DELETE FROM ${table} WHERE link_id IN (SELECT unnest($1::VARCHAR[]))`, [
					listValue(JSON.parse(body) as string[])
				]);
			} else if (kind === 'forget-organization') {
				await change(`DELETE FROM ${table} WHERE organization_id = $1`, [body]);
			}
		}
	}
	await addCounts(clicks);
}

let uncleared = false;
/** Takes what was counted off the list. Also what an earlier try left there. */
function clearCounted() {
	try {
		db.delete(clickPending)
			.where(lte(clickPending.id, step('pending')))
			.run();
		uncleared = false;
	} catch (cause) {
		// They are counted, and never again, so this only costs their space until it works.
		if (!uncleared) console.warn('Counted clicks could not be taken off the list yet.', cause);
		uncleared = true;
	}
}
