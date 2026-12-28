import { and, asc, desc, eq, gte, sql } from 'drizzle-orm';
import { DAY, firstKeptDay } from '#lib/server/click-retention.ts';
import { db } from '#lib/server/db/index.ts';
import { clickCount } from '#lib/server/db/schema.ts';

/** Longer ranges are shown per month, to keep the bars wide enough to read. */
const MAX_DAILY_BARS = 92;
const MAX_REFERRERS = 10;

/**
 * Counts people's clicks on a link, over the last `days` days (in UTC) or since it was created,
 * as far back as clicks are kept.
 */
export function linkStatistics(link: { id: string; createdAt: Date }, days: number | null) {
	const today = Math.floor(Date.now() / DAY);
	const firstKept = firstKeptDay();
	const first = days
		? today - days + 1
		: Math.max(Math.min(Math.floor(link.createdAt.getTime() / DAY), today - 6), firstKept ?? 0);
	const inPeriod = and(
		eq(clickCount.linkId, link.id),
		days || firstKept !== null ? gte(clickCount.day, first) : undefined
	);

	const unit = today - first < MAX_DAILY_BARS ? 'day' : 'month';
	const bars = new Map<number, number>();
	if (unit === 'day') {
		for (let day = first; day <= today; day++) bars.set(day * DAY, 0);
	} else {
		const end = startOfMonth(today);
		for (let month = startOfMonth(first); month <= end; month = nextMonth(month)) {
			bars.set(month, 0);
		}
	}

	const clicks = sql<number>`sum(${clickCount.clicks})`;
	/** By address, such as `go.example.com/menu`. */
	const addresses = new Map<string, number>();
	let total = 0;
	for (const row of db
		.select({ day: clickCount.day, hostname: clickCount.hostname, path: clickCount.path, clicks })
		.from(clickCount)
		.where(inPeriod)
		.groupBy(clickCount.day, clickCount.hostname, clickCount.path)
		.all()) {
		const bar = unit === 'day' ? row.day * DAY : startOfMonth(row.day);
		add(bars, bar, row.clicks);
		add(addresses, `${row.hostname}/${row.path}`, row.clicks);
		total += row.clicks;
	}

	const referrers = db
		.select({ site: clickCount.site, clicks })
		.from(clickCount)
		.where(inPeriod)
		.groupBy(clickCount.site)
		.orderBy(desc(clicks), asc(clickCount.site))
		.all();

	return {
		total,
		unit,
		bars: [...bars].map(([start, clicks]) => ({ start, clicks })),
		addresses,
		referrers: referrers.slice(0, MAX_REFERRERS),
		otherReferrers: referrers.slice(MAX_REFERRERS).reduce((sum, { clicks }) => sum + clicks, 0)
	} as const;
}

function add<Key>(counts: Map<Key, number>, key: Key, clicks: number) {
	counts.set(key, (counts.get(key) ?? 0) + clicks);
}

function startOfMonth(day: number): number {
	const date = new Date(day * DAY);
	return Date.UTC(date.getUTCFullYear(), date.getUTCMonth());
}

function nextMonth(month: number): number {
	const date = new Date(month);
	return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1);
}
