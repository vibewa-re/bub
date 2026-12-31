import { error } from '@sveltejs/kit';
import { and, asc, desc, eq } from 'drizzle-orm';
import {
	dimensionKeys,
	labelOf,
	placeOf,
	type AnalyticsTable,
	type Dimension,
	type FilterKey
} from '#lib/analytics.ts';
import { DAY, firstKeptDay, HOUR } from '#lib/server/click-retention.ts';
import {
	oldestClick,
	readClicks,
	sumClicks,
	type Range,
	type Scope
} from '#lib/server/click-store.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, link, linkPath } from '#lib/server/db/schema.ts';
import { addressesOf } from '#lib/server/links.ts';
import { shownLocations } from '#lib/server/locations.ts';
import { getSettings } from '#lib/server/settings.ts';

/** Longer ranges are shown per week or month, to keep the chart readable. */
const MAX_DAYS = 92;
/** Chosen days up to a year are shown per week, because a few months would make a coarse line. */
const MAX_WEEK_DAYS = 366;
/** A range of all time is at least this long, because a line needs some points. */
const MIN_DAYS = 7;
const MAX_ROWS = 100;

type Unit = 'hour' | 'day' | 'week' | 'month';
type Filter = { key: FilterKey; value: string; label: string };

/**
 * Counts people's clicks on an organization's links, or on a single one, over the period and with
 * the filters in the address.
 */
export async function analyticsOf(
	organizationId: string,
	query: URLSearchParams,
	onlyLink?: string
) {
	const linkId = onlyLink ?? query.get('link') ?? '';
	const hostname = onlyLink ? '' : (query.get('domain') ?? '');

	const known =
		!linkId ||
		db
			.select({ id: link.id })
			.from(link)
			.innerJoin(domain, eq(domain.id, link.domainId))
			.where(and(eq(domain.organizationId, organizationId), eq(link.id, linkId)))
			.get();
	if (!known) error(404, 'Not found');

	const oldest = await oldestClick(organizationId, linkId || null);

	const periods = offeredPeriods();
	const chosen = chosenDays(query);
	const named =
		[query.get('period'), '30d'].find((wanted) => periods.some(({ value }) => value === wanted)) ??
		'all';
	const period = chosen ? 'custom' : named;
	const { unit, range, previous } = periodRange(chosen ?? named, oldest);

	const addresses = linkId ? (addressesOf([linkId]).get(linkId) ?? []) : [];
	// Only a link has a table of paths to choose one from.
	const address = (linkId && query.get('path')) || null;
	const values: Scope['values'] = {};
	for (const key of dimensionKeys) {
		const value = query.get(key);
		if (value !== null) values[key] = value;
	}

	// What the page shows as chosen. A page about a single link doesn't list that link.
	const filters: Filter[] = [];
	if (linkId && !onlyLink) {
		filters.push({ key: 'link', value: linkId, label: nameOf(addresses[0]) });
	}
	if (hostname) filters.push({ key: 'domain', value: hostname, label: hostname });
	if (address) filters.push({ key: 'path', value: address, label: address });
	for (const [key, value] of Object.entries(values) as [Dimension, string][]) {
		filters.push({ key, value, label: labelOf(key, value) });
	}

	const scope: Scope = { organizationId, linkId: linkId || null, hostname, address, values };
	const [{ total, bots, targets, targetCount, found, ...read }, before] = await Promise.all([
		readClicks(scope, range, unit === 'hour'),
		previous ? sumClicks(scope, previous) : 0
	]);
	const points = pointsOf(unit, range);
	for (const [hour, clicks] of read.points) {
		const start = startOf(unit, hour);
		points.set(start, (points.get(start) ?? 0) + clicks);
	}

	const table = (key: Dimension): AnalyticsTable => {
		// Most clicks have no campaign, which isn't one worth listing.
		if (key.startsWith('utm_')) found[key].delete('');
		// The map shows every country, not only the first ones.
		const { top, more } = topOf(found[key], key === 'country' ? Infinity : MAX_ROWS);
		const rows = top.map((row) => ({
			...row,
			label: labelOf(key, row.value),
			place: placeOf(key, row.value)
		}));
		return { rows, more };
	};

	return {
		period,
		periods,
		/** The first and the last day of the period. */
		days: { from: dayOf(range.from), to: dayOf(range.to - 1) },
		/** The days to choose from: those with clicks, and those that are shown already. */
		choosable: {
			from: dayOf(Math.min(range.from, Math.max(oldest ?? Infinity, firstHour()))),
			to: dayOf(Date.now() / HOUR)
		},
		unit,
		points: [...points].map(([hour, clicks]) => ({ start: hour * HOUR, clicks })),
		total,
		/** Compared to the period before, as a fraction, or null if there is nothing to compare to. */
		change: before > 0 ? total / before - 1 : null,
		average: average(total, unit, range),
		linksClicked: linkId ? null : targetCount,
		/** Nothing else is known about bots, so they can't be narrowed down. */
		bots: Object.keys(values).length > 0 ? null : bots,
		/** Whether there was ever a click, no matter the period and the filters. */
		clicked: oldest !== null,
		filters,
		/** Whose data the locations come from, or null if they aren't shown. */
		locations: shownLocations(),
		links: linkId ? null : linkTable(targets),
		paths: linkId ? pathTable(targets, addresses.map(nameOf)) : null,
		tables: Object.fromEntries(dimensionKeys.map((key) => [key, table(key)])) as Record<
			Dimension,
			AnalyticsTable
		>
	};
}

export type Analytics = Awaited<ReturnType<typeof analyticsOf>>;

/** Every link of an organization by its short address, to choose one to filter by. */
export function linkNames(organizationId: string): { value: string; label: string }[] {
	const names = new Map<string, string>();
	for (const { id, ...address } of db
		.select({ id: link.id, hostname: domain.hostname, path: linkPath.path })
		.from(link)
		.innerJoin(linkPath, eq(linkPath.linkId, link.id))
		.innerJoin(domain, eq(domain.id, linkPath.domainId))
		.where(eq(domain.organizationId, organizationId))
		.orderBy(desc(link.createdAt), desc(link.id), asc(linkPath.position))
		.all()) {
		// The main address comes first, before the aliases.
		if (!names.has(id)) names.set(id, nameOf(address));
	}
	return [...names].map(([value, label]) => ({ value, label }));
}

function nameOf(address: { hostname: string; path: string } | undefined): string {
	return address ? `${address.hostname}/${address.path}` : 'Unknown link';
}

/** The values with the most clicks. */
function topOf(counts: Map<string, number>, most = MAX_ROWS) {
	const sorted = [...counts]
		.map(([value, clicks]) => ({ value, clicks }))
		.sort((a, b) => b.clicks - a.clicks || (a.value < b.value ? -1 : 1));
	return { top: sorted.slice(0, most), more: sorted.length > most };
}

function linkTable(counts: Map<string, number>): AnalyticsTable {
	const { top, more } = topOf(counts);
	const ids = top.map(({ value }) => value);
	const addresses = addressesOf(ids);
	return {
		rows: top.map((row) => ({ ...row, label: nameOf(addresses.get(row.value)?.[0]) })),
		more
	};
}

/** A link's addresses. Clicks outlive them, so some may be removed by now. */
function pathTable(counts: Map<string, number>, current: string[]): AnalyticsTable {
	const { top, more } = topOf(counts);
	const [main] = current;
	// The domain only matters once there are several.
	const start = main?.slice(0, main.indexOf('/') + 1);
	const sameDomain =
		start !== undefined &&
		[...current, ...top.map(({ value }) => value)].every((address) => address.startsWith(start));
	return {
		rows: top.map((row) => ({
			...row,
			label: sameDomain ? row.value.slice(start.length - 1) : row.value,
			removed: !current.includes(row.value)
		})),
		more
	};
}

/** The periods to choose from. None is longer than clicks are kept. */
function offeredPeriods(): { value: string; label: string }[] {
	const kept = getSettings().clickRetentionDays;
	return [
		{ value: '6h', label: 'Last 6 hours' },
		{ value: '24h', label: 'Last 24 hours' },
		{ value: '7d', label: 'Last 7 days' },
		...(kept === null || kept > 30 ? [{ value: '30d', label: 'Last 30 days' }] : []),
		...(kept === null || kept > 365 ? [{ value: '12mo', label: 'Last 12 months' }] : []),
		{ value: 'all', label: kept === null ? 'All time' : `Last ${kept} days` }
	];
}

/** The day that an hour is in, such as `2026-01-31`. */
const dayOf = (hour: number) => new Date(hour * HOUR).toISOString().slice(0, 10);

/** The first hour whose clicks are kept. */
const firstHour = () => (firstKeptDay() ?? 0) * 24;

/**
 * The days from `from` to `to` in the address, both included, or null if those aren't two days in
 * order. Leaves out what is yet to come and what is deleted already.
 */
function chosenDays(query: URLSearchParams): Range | null {
	const [first, last] = ['from', 'to'].map((name) => {
		const day = query.get(name) ?? '';
		const hour = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(day) / HOUR : NaN;
		// Some days don't exist, such as the 31st of February.
		return !Number.isNaN(hour) && dayOf(hour) === day ? hour : NaN;
	});
	const from = Math.max(first, firstHour());
	const to = Math.min(last + 24, Math.floor(Date.now() / HOUR) + 1);
	return first <= last && from < to ? { from, to } : null;
}

function periodRange(
	period: string | Range,
	oldest: number | null
): { unit: Unit; range: Range; previous: Range | null } {
	const to = typeof period === 'string' ? Math.floor(Date.now() / HOUR) + 1 : period.to;
	const today = startOf('day', to - 1);
	const kept = firstKeptDay();

	/**
	 * The same stretch right before, up to the same time of day. Not if some of it is deleted or
	 * from before the first click, because half a period would make for a rise that isn't one.
	 */
	const compared = (unit: Unit, from: number, length: number) => {
		const complete =
			(kept === null || from - length >= kept * 24) && oldest !== null && oldest <= from - length;
		const previous = complete ? { from: from - length, to: to - length } : null;
		return { unit, range: { from, to }, previous };
	};

	if (typeof period !== 'string') {
		const { from } = period;
		const days = Math.ceil((to - from) / 24);
		const unit =
			days === 1 ? 'hour' : days <= MAX_DAYS ? 'day' : days <= MAX_WEEK_DAYS ? 'week' : 'month';
		return compared(unit, from, days * 24);
	}
	if (period === '6h') return compared('hour', to - 6, 6);
	if (period === '24h') return compared('hour', to - 24, 24);
	if (period === '7d') return compared('day', today - 6 * 24, 7 * 24);
	if (period === '30d') return compared('day', today - 29 * 24, 30 * 24);
	if (period === '12mo') {
		const month = new Date(startOf('month', today) * HOUR);
		const from = month.setUTCMonth(month.getUTCMonth() - 11) / HOUR;
		return compared('month', from, 365 * 24);
	}
	const from =
		kept === null
			? Math.min(startOf('day', oldest ?? today), today - (MIN_DAYS - 1) * 24)
			: kept * 24;
	const unit = (today - from) / 24 < MAX_DAYS ? 'day' : 'month';
	return { unit, range: { from, to }, previous: null };
}

/** The hour in which an hour's day, week or month starts. */
function startOf(unit: Unit, hour: number): number {
	if (unit === 'hour') return hour;
	if (unit === 'day') return hour - (hour % 24);
	// Weeks start on Monday, and 1970 started on a Thursday.
	if (unit === 'week') return hour - ((hour + 3 * 24) % (7 * 24));
	const date = new Date(hour * HOUR);
	return Date.UTC(date.getUTCFullYear(), date.getUTCMonth()) / HOUR;
}

/** Every hour, day, week or month of a range, each still without clicks. */
function pointsOf(unit: Unit, { from, to }: Range): Map<number, number> {
	const points = new Map<number, number>();
	const date = new Date(startOf(unit, from) * HOUR);
	while (date.getTime() < to * HOUR) {
		points.set(date.getTime() / HOUR, 0);
		if (unit === 'hour') date.setTime(date.getTime() + HOUR);
		else if (unit === 'day') date.setTime(date.getTime() + DAY);
		else if (unit === 'week') date.setTime(date.getTime() + 7 * DAY);
		else date.setUTCMonth(date.getUTCMonth() + 1);
	}
	return points;
}

/** Per hour for a day or less, otherwise per day. Counts the day that isn't over yet as one. */
function average(total: number, unit: Unit, { from, to }: Range) {
	return unit === 'hour'
		? ({ per: 'hour', clicks: total / (to - from) } as const)
		: ({ per: 'day', clicks: total / Math.ceil((to - from) / 24) } as const);
}
