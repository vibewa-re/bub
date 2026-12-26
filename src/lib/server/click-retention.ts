import { setImmediate } from 'node:timers/promises';
import { and, eq, inArray, lt } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { click, clickCount, link } from '#lib/server/db/schema.ts';
import { getSettings } from '#lib/server/settings.ts';

export const DAY = 86_400_000;
const HOUR = DAY / 24;
/** Few enough that visitors don't notice the wait. */
const BATCH = 500;

/**
 * The first day (in UTC, counted from 1970) whose clicks are kept, or null without a limit.
 * Whole days, so that what is stored is exactly what the statistics can show.
 */
export function firstKeptDay(): number | null {
	const days = getSettings().clickRetentionDays;
	return days === null ? null : Math.floor(Date.now() / DAY) - days + 1;
}

let queue = Promise.resolve();

/** Deletes clicks from before the limit, after any earlier call is done, so a new limit applies to all. */
export function deleteOldClicks(): Promise<void> {
	queue = queue.then(deletePass).catch((cause: unknown) => {
		console.error('Old clicks could not be deleted; trying again within an hour.', cause);
	});
	return queue;
}

/** Runs now and every hour from now on. */
export function scheduleClickDeletion() {
	void deleteOldClicks();
	setInterval(() => void deleteOldClicks(), HOUR).unref();
}

/** Goes link by link, which the index makes fast, and lets requests in between. */
async function deletePass() {
	if (firstKeptDay() === null) return;
	for (const { id } of db.select({ id: link.id }).from(link).all()) {
		await setImmediate();
		// Read again for each link, because an administrator can lift the limit meanwhile. A link that
		// was started gets finished, so that its counts match its clicks.
		const first = firstKeptDay();
		if (first === null) return;

		const old = db
			.select({ id: click.id })
			.from(click)
			.where(and(eq(click.linkId, id), lt(click.createdAt, new Date(first * DAY))))
			.limit(BATCH);
		while (db.delete(click).where(inArray(click.id, old)).run().changes === BATCH) {
			await setImmediate();
		}
		db.delete(clickCount)
			.where(and(eq(clickCount.linkId, id), lt(clickCount.day, first)))
			.run();
	}
}
