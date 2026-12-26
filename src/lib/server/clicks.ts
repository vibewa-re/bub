import { sql } from 'drizzle-orm';
import { isBot } from '#lib/server/bots.ts';
import { DAY } from '#lib/server/click-retention.ts';
import { db } from '#lib/server/db/index.ts';
import { click, clickCount } from '#lib/server/db/schema.ts';
import { siteOf } from '#lib/server/sites.ts';

/** Stores a visit to a link, and counts it unless it was a bot's. */
export function recordClick(linkId: string, path: string, headers: Headers) {
	const createdAt = new Date();
	const referrer = headers.get('referer');
	const userAgent = headers.get('user-agent');
	const bot = isBot(userAgent);

	db.transaction((tx) => {
		tx.insert(click).values({ linkId, path, referrer, userAgent, bot, createdAt }).run();
		if (bot) return;
		tx.insert(clickCount)
			.values({
				linkId,
				day: Math.floor(createdAt.getTime() / DAY),
				path,
				site: siteOf(referrer),
				clicks: 1
			})
			.onConflictDoUpdate({
				target: [clickCount.linkId, clickCount.day, clickCount.path, clickCount.site],
				set: { clicks: sql`${clickCount.clicks} + 1` }
			})
			.run();
	});
}
