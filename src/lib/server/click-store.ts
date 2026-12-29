/**
 * Where clicks are counted, and where the pages read the counts from. The parts:
 *
 * - click-store/file.ts: the DuckDB file with the counts.
 * - click-store/queue.ts: how a click gets from a link into that file.
 * - click-store/read.ts: what the pages ask.
 * - click-store/backup.ts: handing a copy of the file to a backup, and taking one back.
 * - click-store/old-log.ts: counting the clicks that bub 0.3 and older kept one by one.
 */
import { setTimeout } from 'node:timers';
import {
	answerBackup,
	backupRunning,
	removeLeftovers,
	restoreSnapshot,
	watchForBackups
} from './click-store/backup.ts';
import { change, FILE, inTurn, openCounts, saysDamage } from './click-store/file.ts';
import { keepLogFrom, logNeedsWork, prepareLog, workOnLog } from './click-store/old-log.ts';
import { movePending, prepareQueue } from './click-store/queue.ts';

export type { Click } from './click-store/file.ts';
export { nameLoggedDomain } from './click-store/old-log.ts';
export { countClick, forgetLinks, forgetOrganization } from './click-store/queue.ts';
export {
	clicksPerLink,
	oldestClick,
	readClicks,
	sumClicks,
	type Range,
	type Reading,
	type Scope
} from './click-store/read.ts';

/** How often clicks move into the counts, in milliseconds. Pages don't wait: reading moves them too. */
const INTERVAL = 2000;

/** Gets everything ready when bub starts, and keeps counting clicks from then on. */
export async function startClickStore() {
	restoreSnapshot();
	await openCounts();
	removeLeftovers();
	await prepareLog();
	prepareQueue();
	watchForBackups(() => void answerBackup(movePending).catch(() => {}));
	void work();
}

let failing = false;
/** One round of everything that happens without being asked for, and then the next. */
async function work() {
	try {
		await inTurn(() => movePending());
		await answerBackup(movePending);
		await workOnLog();
		failing = false;
	} catch (cause) {
		// Only once, or it fills the logs. The clicks wait in the database meanwhile.
		if (!failing) {
			console.error('Clicks could not be counted; bub keeps them and retries.', cause);
			if (saysDamage(cause)) {
				console.error(
					`${FILE} seems to be damaged, so this won't get better by itself. Stop bub and ` +
						'restore a backup, or move the file away to start counting anew.'
				);
			}
		}
		failing = true;
	}
	// Without a break while there is a log from before an update to work through.
	const busy = logNeedsWork() && !failing && !backupRunning();
	setTimeout(() => void work(), busy ? 0 : INTERVAL).unref();
}

/**
 * Deletes the counts from before a day, which is counted from 1970, in UTC. Day 0 means that
 * there is no limit.
 */
export async function deleteCountsBefore(day: number) {
	await inTurn(async () => {
		await movePending();
		// Those of a log from before an update stay until they are checked against it, and are
		// left out after that.
		keepLogFrom(day * 24);
		await change(`DELETE FROM click_count WHERE hour < ${day * 24}`);
	});
}
