/**
 * The update from bub 0.3 and older, which kept every click on its own in the table `click` of
 * the database, with its user agent and the address it came from.
 *
 * An update leaves that log alone, because it is the only record of those clicks. Once bub runs,
 * it works through three steps, bit by bit, so that links work right away however long the log is:
 *
 * 1. Count the log into a table of its own, `log_count`. Pages show it along with the new counts.
 * 2. Check those counts against the log. If they agree, they join the others in `click_count`.
 * 3. Delete the log and give its space back to the disk.
 *
 * bub can stop at any point and carries on where it was. None of the steps runs during a backup,
 * whose copy of the database has to fit to its copy of the counts.
 */
import { setImmediate } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { isBot } from '#lib/server/bots.ts';
import { db } from '#lib/server/db/index.ts';
import { deviceOf } from '#lib/server/devices.ts';
import { siteOf } from '#lib/server/sites.ts';
import { backupRunning } from './backup.ts';
import { addCounts, ask, change, hasStep, inTurn, step, transaction, type Click } from './file.ts';

/** How many clicks are counted at once. Few, because much has to be worked out for each. */
const COUNTED = 1000;
/** How many clicks are checked or deleted at once. */
const CHECKED = 20_000;
const DELETED = 1000;
/** How long a step works before others get their turn, in milliseconds. */
const SLICE = 1000;
/** How much the database may hold, in bytes, for bub to rewrite it without being asked. */
const LARGEST_SHRUNK = 256 * 1024 * 1024;

let hasLog = false;
/** The counts differ from the log, which shouldn't be possible. Both stay until someone looks. */
let incomplete = false;
/** The log was counted a second time since bub started, because the first didn't agree with it. */
let recounted = false;
/** The counts are safely on the disk, so the log can go. */
let saved = false;
/** The first hour that is kept, if there is a limit. Applies to the clicks of the log too. */
let keptFrom = 0;

const counting = () => hasLog && step('log') < step('log_end');
/** Counted or not, the log's clicks are in a table of their own until they are checked. */
const unchecked = () => hasLog && step('log_checked') === 0;

/** Whether there is work left that doesn't have to wait for anything. */
export const logNeedsWork = () => hasLog && !incomplete;

/** Tells from which hour on clicks are kept. 0 without a limit. */
export function keepLogFrom(hour: number) {
	keptFrom = hour;
}

/** What to read counts from: also those of the log, as long as they are on their own. */
export const countsToRead = () =>
	unchecked()
		? `(SELECT * FROM click_count UNION ALL
			SELECT * FROM log_count WHERE hour >= ${keptFrom}) AS click_count`
		: 'click_count';

/** Finds out when bub starts whether there is a log, and how far its update got. */
export async function prepareLog() {
	hasLog = Boolean(
		db.get(sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'click'`)
	);
	incomplete = step('log_incomplete') === 1;
	if (hasLog && !hasStep('log_end')) {
		// Nothing adds to the log anymore, so its last click is the last there is to count.
		const { last } = db.get<{ last: number }>(sql`SELECT coalesce(max(id), 0) AS last FROM click`);
		await inTurn(() =>
			transaction(() => change('DELETE FROM log_count'), { log: 0, log_end: last })
		);
	}
	// What a restored backup carried, for example.
	if (!hasLog) shrinkDatabase();
}

/** Does a bit of whichever step is next. */
export async function workOnLog() {
	await countLog();
	await checkLog();
	await dropLog();
}

/**
 * Has to be called in the transaction that moves a link to another domain. The oldest clicks in the
 * log don't say which domain they were on, which was the one that the link is about to leave.
 */
export function nameLoggedDomain(linkId: string, hostname: string) {
	if (!hasLog) return;
	db.run(
		sql`UPDATE click SET hostname = ${hostname} WHERE link_id = ${linkId} AND hostname IS NULL`
	);
}

/** A click of the log that still belongs to a link, with the organization that link is in. */
const LOGGED = sql`FROM click JOIN link ON link.id = click.link_id JOIN domain ON domain.id = link.domain_id`;

type Logged = {
	id: number;
	organizationId: string;
	linkId: string;
	hostname: string;
	path: string;
	referrer: string | null;
	userAgent: string | null;
	bot: number;
	createdAt: number;
};

/** How many user agents are remembered at once. */
const MOST_SENDERS = 10_000;
/** What a user agent says about who sent it, which takes a while to work out. Few are unique. */
const senders = new Map<string | null, { bot: boolean; device: ReturnType<typeof deviceOf> }>();

function clickOf(logged: Logged): Click {
	const { organizationId, linkId, hostname, path, userAgent, referrer, createdAt } = logged;
	let sender = senders.get(userAgent);
	if (!sender) {
		// A long log can have more of them than fit into memory.
		if (senders.size >= MOST_SENDERS) senders.clear();
		sender = { bot: isBot(userAgent), device: deviceOf(userAgent) };
		senders.set(userAgent, sender);
	}
	// More bots are recognized by now.
	const bot = logged.bot === 1 || sender.bot;
	return {
		organizationId,
		linkId,
		hostname,
		path,
		hour: Math.floor(createdAt / 3_600_000),
		site: bot ? '' : siteOf(referrer),
		...(bot ? { browser: '', os: '', device: '' } : sender.device),
		// The log doesn't say which campaign a click belonged to, or where it came from.
		utmSource: '',
		utmMedium: '',
		utmCampaign: '',
		utmTerm: '',
		utmContent: '',
		country: '',
		region: '',
		city: '',
		bot
	};
}

/** Step 1. */
async function countLog() {
	const began = Date.now();
	while (counting() && !backupRunning() && Date.now() - began < SLICE) {
		if (step('log') === 0) {
			console.log('Counting the clicks from before the update. Links work meanwhile.');
		}
		// Read in its turn, so that no link is deleted from the counts between reading and adding.
		await inTurn(async () => {
			if (backupRunning()) return;
			const end = step('log_end');
			const rows = db.all<Logged>(sql`
				SELECT click.id, domain.organization_id AS organizationId, click.link_id AS linkId,
					-- Missing from when every path was on the domain of its link.
					coalesce(click.hostname, domain.hostname) AS hostname,
					click.path, click.referrer, click.user_agent AS userAgent, click.bot,
					click.created_at AS createdAt
				${LOGGED}
				WHERE click.id > ${step('log')} AND click.id <= ${end}
				ORDER BY click.id LIMIT ${COUNTED}`);
			// Fewer than asked for means that these were the last.
			const reached = rows.length < COUNTED ? end : rows.at(-1)!.id;
			await transaction(() => addCounts(rows.map(clickOf), 'log_count'), { log: reached });
		});
		// Lets links be opened in between.
		await setImmediate();
	}
}

/**
 * What stands for a link's clicks in the check: how many there are, and their hours and the
 * squares of those, each added up. Counts in a wrong hour change the sums. The squares are there
 * because two wrong hours can cancel each other out in a plain sum.
 */
type Sums = { clicks: number; hours: number; squares: bigint };
const NONE: Sums = { clicks: 0, hours: 0, squares: 0n };

const same = (a: Sums, b: Sums) =>
	a.clicks === b.clicks && a.hours === b.hours && a.squares === b.squares;

/** The sums of each link, from the log. In parts, because all at once would hold up links. */
async function sumsInLog(): Promise<Map<string, Sums>> {
	const sums = new Map<string, Sums>();
	for (let from = 0; from < step('log_end'); from += CHECKED) {
		const to = Math.min(from + CHECKED, step('log_end'));
		const rows = db.all<{ linkId: string; clicks: number; hours: number; squares: string }>(sql`
			SELECT click.link_id AS linkId, count(*) AS clicks, sum(click.created_at / 3600000) AS hours,
				-- As text, because the sum of all parts is more than a number holds exactly.
				CAST(sum((click.created_at / 3600000) * (click.created_at / 3600000)) AS TEXT) AS squares
			${LOGGED} WHERE click.id > ${from} AND click.id <= ${to} GROUP BY click.link_id`);
		for (const { linkId, clicks, hours, squares } of rows) {
			const sum = sums.get(linkId) ?? NONE;
			sums.set(linkId, {
				clicks: sum.clicks + clicks,
				hours: sum.hours + hours,
				squares: sum.squares + BigInt(squares)
			});
		}
		await setImmediate();
	}
	return sums;
}

/** The sums of each link, from what was counted. */
async function sumsInCounts(): Promise<Map<string, Sums>> {
	const rows = await ask<[string, number, number, string]>(
		`SELECT link_id, sum(clicks + bots)::DOUBLE, sum(hour::UBIGINT * (clicks + bots))::DOUBLE,
			sum(hour::HUGEINT * hour * (clicks + bots))::VARCHAR
		FROM log_count GROUP BY link_id`
	);
	return new Map(
		rows.map(([linkId, clicks, hours, squares]) => [
			linkId,
			{ clicks, hours, squares: BigInt(squares) }
		])
	);
}

/** Step 2. */
async function checkLog() {
	if (!unchecked() || counting() || incomplete || backupRunning()) return;
	const logged = await sumsInLog();
	await inTurn(async () => {
		if (backupRunning()) return;
		const counted = await sumsInCounts();
		// Links that were deleted meanwhile are on their way out of both, at different times. For
		// those that are still there, nothing can have changed since either was read.
		const links = db.all<{ id: string }>(sql`SELECT id FROM link`).map(({ id }) => id);
		const inLog = (link: string) => logged.get(link) ?? NONE;
		const inCounts = (link: string) => counted.get(link) ?? NONE;

		const different = links.find((link) => !same(inLog(link), inCounts(link)));
		if (different === undefined) {
			await transaction(
				async () => {
					await change(`INSERT INTO click_count SELECT * FROM log_count WHERE hour >= ${keptFrom}`);
					await change('DELETE FROM log_count');
				},
				{ log_checked: 1 }
			);
			const clicks = [...logged.values()].reduce((sum, link) => sum + link.clicks, 0);
			console.log(`All ${clicks} clicks from before the update are counted. Deleting their log.`);
			return;
		}

		// With fewer clicks in the log than were counted, part of the log is gone already, as when
		// the database is a copy from while it was being deleted. The counts are then the only
		// record of those clicks and have to stay.
		const whole = links.every((link) => inLog(link).clicks >= inCounts(link).clicks);
		if (whole && !recounted) {
			// Nothing is lost by counting a whole log again. That is enough if the counts were ahead
			// of the database, as after a power cut.
			recounted = true;
			console.warn(
				`The counts of the clicks from before the update don't agree with their log for the ` +
					`link ${different}. Counting them again.`
			);
			await transaction(() => change('DELETE FROM log_count'), { log: 0 });
			return;
		}
		incomplete = true;
		// Remembered, so that the next start doesn't try all of it again.
		await transaction(async () => {}, { log_incomplete: 1 });
		console.error(
			`The log from before the update has ${inLog(different).clicks} clicks for the link ` +
				`${different}, but ${inCounts(different).clicks} were counted, or at other times. ` +
				'The log stays as it is. Please report this at https://github.com/vibewa-re/bub/issues.'
		);
	});
}

/** Step 3. */
async function dropLog() {
	if (!hasLog || step('log_checked') === 0 || backupRunning()) return;
	if (!saved) {
		// From here on the counts don't depend on anything that could still be undone.
		await inTurn(() => change('CHECKPOINT'));
		saved = true;
	}
	const began = Date.now();
	// A table this large would take long to drop in one go, during which no link could be opened.
	while (!backupRunning() && Date.now() - began < SLICE) {
		const { changes } = db.run(
			sql`DELETE FROM click WHERE id IN (SELECT id FROM click LIMIT ${DELETED})`
		);
		await setImmediate();
		if (changes > 0) continue;
		if (backupRunning()) return;
		db.run(sql`DROP TABLE click`);
		hasLog = false;
		senders.clear();
		shrinkDatabase();
		console.log('The log of clicks from before the update is deleted.');
		return;
	}
}

/** Gives the space of what was deleted back to the disk, if that is a lot. Takes a moment. */
function shrinkDatabase() {
	const [{ freelist_count: free }] = db.all<{ freelist_count: number }>(sql`PRAGMA freelist_count`);
	const [{ page_count: pages }] = db.all<{ page_count: number }>(sql`PRAGMA page_count`);
	// From 1 MB on, if that is a quarter of the file.
	if (free < 256 || free < pages / 4) return;
	const [{ page_size: size }] = db.all<{ page_size: number }>(sql`PRAGMA page_size`);
	// No link can be opened meanwhile, for about a second per 100 MB of what stays.
	if ((pages - free) * size > LARGEST_SHRUNK) {
		console.warn(
			`${Math.round((free * size) / 1e6)} MB of the database are unused. It is too large to make ` +
				'smaller while bub runs. The space is used again for what is added. To give it back ' +
				'to the disk, stop bub and run VACUUM on the database.'
		);
		return;
	}
	try {
		db.run(sql`VACUUM`);
		db.run(sql`PRAGMA wal_checkpoint(TRUNCATE)`);
	} catch (cause) {
		// Such as without enough room for the copy this makes. It is tried again at the next start.
		console.warn('The database could not be made smaller.', cause);
	}
}
