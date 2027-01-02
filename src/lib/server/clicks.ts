import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { isBot } from '#lib/server/bots.ts';
import { campaignOf } from '#lib/server/campaigns.ts';
import { HOUR } from '#lib/server/click-retention.ts';
import { countClick } from '#lib/server/click-store.ts';
import { db } from '#lib/server/db/index.ts';
import { link } from '#lib/server/db/schema.ts';
import { deviceOf, readHints } from '#lib/server/devices.ts';
import { locationOf, unknownLocation } from '#lib/server/locations.ts';
import { siteOf } from '#lib/server/sites.ts';
import { announceClick } from '#lib/server/webhooks/announce.ts';

/**
 * Stores a visit to a link, and counts it unless it was a bot's. Bots don't use up limited links
 * either, or posting one in a chat would, because of the preview. Webhooks don't hear of them.
 */
export function recordClick(
	{ id: linkId, destination }: { id: string; destination: string },
	{
		organizationId,
		hostname,
		path,
		query
	}: { organizationId: string; hostname: string; path: string; query: URLSearchParams },
	headers: Headers,
	/** Only used to look up where it is, and stored nowhere. */
	address: string | null,
	referrer = headers.get('referer')
) {
	const createdAt = new Date();
	const userAgent = headers.get('user-agent');
	const bot = isBot(userAgent, headers.get('sec-ch-ua'));
	const about = {
		...deviceOf(userAgent, readHints(headers)),
		...campaignOf(query, destination),
		...(bot || !address ? unknownLocation : locationOf(address))
	};

	// Without a user agent and the like, the clicks of all bots share few rows.
	const nothing = {
		browser: '',
		os: '',
		device: '',
		...campaignOf(new URLSearchParams(), ''),
		...unknownLocation
	};

	db.transaction((tx) => {
		countClick({
			organizationId,
			linkId,
			hour: Math.floor(createdAt.getTime() / HOUR),
			hostname,
			path,
			site: bot ? '' : siteOf(referrer),
			...(bot ? nothing : about),
			bot
		});
		if (bot) return;
		tx.update(link)
			.set({ uses: sql`${link.uses} + 1` })
			.where(and(eq(link.id, linkId), isNotNull(link.maxUses)))
			.run();
		announceClick(organizationId, linkId, {
			createdAt,
			hostname,
			path,
			site: siteOf(referrer),
			...about
		});
	});
}
