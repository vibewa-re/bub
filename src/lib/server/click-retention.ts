import { deleteCountsBefore } from '#lib/server/click-store.ts';
import { getSettings } from '#lib/server/settings.ts';

export const DAY = 86_400_000;
export const HOUR = DAY / 24;

/**
 * The first day (in UTC, counted from 1970) whose clicks are kept, or null without a limit.
 * Whole days, so that what is stored is exactly what the statistics can show.
 */
export function firstKeptDay(): number | null {
	const days = getSettings().clickRetentionDays;
	return days === null ? null : firstOf(days);
}

const firstOf = (days: number) => Math.floor(Date.now() / DAY) - days + 1;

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

async function deletePass() {
	// Also without a limit, so that one that was taken back no longer applies to anything.
	await deleteCountsBefore(firstKeptDay() ?? 0);
}
