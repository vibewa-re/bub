import { and, count, eq, gte, sql } from 'drizzle-orm';
import { DAY, firstKeptDay } from '#lib/server/click-retention.ts';
import { db } from '#lib/server/db/index.ts';
import { click } from '#lib/server/db/schema.ts';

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
		eq(click.linkId, link.id),
		eq(click.bot, false),
		days || firstKept !== null ? gte(click.createdAt, new Date(first * DAY)) : undefined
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

	const paths = new Map<string, number>();
	let total = 0;
	// The divisor is written out because bound numbers are floats, which would keep the fraction.
	const day = sql<number>`${click.createdAt} / 86400000`;
	for (const row of db
		.select({ day, path: click.path, clicks: count() })
		.from(click)
		.where(inPeriod)
		.groupBy(day, click.path)
		.all()) {
		const bar = unit === 'day' ? row.day * DAY : startOfMonth(row.day);
		add(bars, bar, row.clicks);
		add(paths, row.path, row.clicks);
		total += row.clicks;
	}

	const sites = new Map<string, number>();
	for (const row of db
		.select({ referrer: click.referrer, clicks: count() })
		.from(click)
		.where(inPeriod)
		.groupBy(click.referrer)
		.all()) {
		add(sites, siteOf(row.referrer), row.clicks);
	}
	const referrers = [...sites]
		.map(([site, clicks]) => ({ site, clicks }))
		.sort((a, b) => b.clicks - a.clicks || a.site.localeCompare(b.site));

	return {
		total,
		unit,
		bars: [...bars].map(([start, clicks]) => ({ start, clicks })),
		paths,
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

/** The site a click came from, or '' when the browser didn't say. */
function siteOf(referrer: string | null): string {
	return (referrer && URL.parse(referrer)?.hostname.replace(/^www\./, '')) || '';
}
