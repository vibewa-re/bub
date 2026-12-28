import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { isBot } from '#lib/server/bots.ts';
import { DAY } from '#lib/server/click-retention.ts';
import { db } from '#lib/server/db/index.ts';
import { click, clickCount, link } from '#lib/server/db/schema.ts';
import { siteOf } from '#lib/server/sites.ts';

/**
 * Stores a visit to a link, and counts it unless it was a bot's. Bots don't use up limited links
 * either, or posting one in a chat would, because of the preview.
 */
export function recordClick(
	linkId: string,
	{ hostname, path }: { hostname: string; path: string },
	headers: Headers,
	referrer = headers.get('referer')
) {
	const createdAt = new Date();
	const userAgent = headers.get('user-agent');
	const bot = isBot(userAgent);

	db.transaction((tx) => {
		tx.insert(click).values({ linkId, hostname, path, referrer, userAgent, bot, createdAt }).run();
		if (bot) return;
		tx.insert(clickCount)
			.values({
				linkId,
				day: Math.floor(createdAt.getTime() / DAY),
				hostname,
				path,
				site: siteOf(referrer),
				clicks: 1
			})
			.onConflictDoUpdate({
				target: [
					clickCount.linkId,
					clickCount.day,
					clickCount.hostname,
					clickCount.path,
					clickCount.site
				],
				set: { clicks: sql`${clickCount.clicks} + 1` }
			})
			.run();
		tx.update(link)
			.set({ uses: sql`${link.uses} + 1` })
			.where(and(eq(link.id, linkId), isNotNull(link.maxUses)))
			.run();
	});
}
