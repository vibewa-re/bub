/**
 * Reading the counts, for the pages.
 *
 * Each of these first counts whatever still waits in the database, so that the numbers include
 * every click until now.
 */
import { listValue, type DuckDBConnection, type DuckDBValue } from '@duckdb/node-api';
import { dimensionKeys, type Dimension } from '#lib/analytics.ts';
import { connect } from './file.ts';
import { countsToRead } from './old-log.ts';
import { upToDate } from './queue.ts';

/** How many values are read for each table. More than any of them shows, and than there are countries. */
const MOST = 300;
/**
 * How many questions DuckDB answers at once. Few, because each keeps one of the threads busy that
 * Node.js shares with reading files and checking passwords.
 */
const READERS = 3;

/** From one hour up to, but not including, another. Both are counted from 1970, in UTC. */
export type Range = { from: number; to: number };

/** Which clicks to look at. */
export type Scope = {
	organizationId: string;
	/** Only those on this link, or on all links of the organization if null. */
	linkId: string | null;
	/** Only those on this domain, unless ''. */
	hostname: string;
	/** Only those at this address, as `hostname/path`, unless null. */
	address: string | null;
	values: Partial<Record<Dimension, string>>;
};

export type Reading = {
	/** By the hour, or if those weren't asked for, by the hour that each day starts with. */
	points: Map<number, number>;
	/** By address for a single link, otherwise by link. Leaves out those with the fewest clicks. */
	targets: Map<string, number>;
	/** How many targets there are, including those left out. */
	targetCount: number;
	/** The clicks per value. Leaves out those with the fewest, and clicks without a campaign. */
	found: Record<Dimension, Map<string, number>>;
	total: number;
	bots: number;
};

/**
 * Where each dimension is found in DuckDB. Several places share a name, so regions and cities
 * include what they are part of, such as `US|Oregon|Portland`.
 */
const columns = {
	source: 'site',
	utm_campaign: 'utm_campaign',
	utm_source: 'utm_source',
	utm_medium: 'utm_medium',
	utm_term: 'utm_term',
	utm_content: 'utm_content',
	browser: 'browser',
	os: 'os',
	device: 'device',
	country: 'country',
	region: "CASE WHEN region = '' THEN '' ELSE country || '|' || region END",
	city: "CASE WHEN city = '' THEN '' ELSE country || '|' || region || '|' || city END"
} as const satisfies Record<Dimension, string>;

/** What the columns made of several are made of. */
const parts: Partial<Record<Dimension, string>> = {
	region: 'country, region',
	city: 'country, region, city'
};

/** Connections that aren't reading anything right now. */
const idle: DuckDBConnection[] = [];
const waiting: ((connection: DuckDBConnection) => void)[] = [];
let readers = 0;

async function select<Row extends unknown[]>(query: string, values: DuckDBValue[]): Promise<Row[]> {
	// Few at once, because each keeps one of the threads busy that Node.js shares with reading
	// files and checking passwords.
	let connection = idle.pop();
	if (!connection && readers < READERS) {
		readers++;
		connection = await connect();
	}
	connection ??= await new Promise<DuckDBConnection>((resolve) => waiting.push(resolve));
	try {
		return (await connection.runAndReadAll(query, values)).getRows() as Row[];
	} finally {
		const next = waiting.shift();
		if (next) next(connection);
		else idle.push(connection);
	}
}

const ADDRESS = "hostname || '/' || path";

function conditionOf({ organizationId, linkId, hostname, address, values }: Scope, range: Range) {
	const parameters: DuckDBValue[] = [];
	const only = (column: string, value: string) => `${column} = $${parameters.push(value)}`;
	const conditions = [
		only('organization_id', organizationId),
		`hour >= ${range.from} AND hour < ${range.to}`
	];
	if (linkId) conditions.push(only('link_id', linkId));
	if (hostname) conditions.push(only('hostname', hostname));
	if (address !== null) conditions.push(only(ADDRESS, address));
	for (const [key, value] of Object.entries(values)) {
		conditions.push(only(columns[key as Dimension], value));
	}
	return { where: conditions.join(' AND '), parameters };
}

/** The first hour with a click by a person, or null without any. */
export async function oldestClick(
	organizationId: string,
	linkId: string | null
): Promise<number | null> {
	await upToDate();
	const [[hour]] = await select<[number | null]>(
		`SELECT min(hour) FROM ${countsToRead()}
		WHERE organization_id = $1 AND clicks > 0 ${linkId ? 'AND link_id = $2' : ''}`,
		linkId ? [organizationId, linkId] : [organizationId]
	);
	return hour;
}

/**
 * Everything a page of analytics shows. One question per table, because DuckDB adds up a single
 * column far faster than several at once.
 */
export async function readClicks(scope: Scope, range: Range, hourly: boolean): Promise<Reading> {
	await upToDate();
	const { where, parameters } = conditionOf(scope, range);
	const from = `FROM ${countsToRead()} WHERE ${where}`;
	const top = (value: string, source = from) =>
		select<[string, number, bigint]>(
			`SELECT ${value} AS value, sum(clicks)::DOUBLE AS clicks, count(*) OVER () AS found
			${source} GROUP BY value HAVING sum(clicks) > 0
			ORDER BY clicks DESC, value LIMIT ${MOST}`,
			parameters
		);
	const [points, targets, ...values] = await Promise.all([
		select<[number, number, number]>(
			`SELECT ${hourly ? 'hour' : 'hour // 24 * 24'} AS start, sum(clicks)::DOUBLE, sum(bots)::DOUBLE
			${from} GROUP BY start`,
			parameters
		),
		top(scope.linkId ? ADDRESS : 'link_id'),
		...dimensionKeys.map((key) => {
			// Most clicks have no campaign, and those aren't listed.
			if (key.startsWith('utm_')) return top(columns[key], `${from} AND ${columns[key]} <> ''`);
			// Putting names together takes far longer than adding up, so only once for each place.
			const grouped = parts[key];
			return top(
				columns[key],
				grouped && `FROM (SELECT ${grouped}, sum(clicks) AS clicks ${from} GROUP BY ${grouped})`
			);
		})
	]);
	const counted = (rows: [string, number, bigint][]) =>
		new Map(rows.map(([value, clicks]) => [value, clicks]));
	return {
		points: new Map(
			points.filter(([, clicks]) => clicks > 0).map(([start, clicks]) => [start, clicks])
		),
		targets: counted(targets),
		targetCount: Number(targets[0]?.[2] ?? 0),
		found: Object.fromEntries(
			dimensionKeys.map((key, index) => [key, counted(values[index])])
		) as Reading['found'],
		total: points.reduce((sum, [, clicks]) => sum + clicks, 0),
		bots: points.reduce((sum, [, , bots]) => sum + bots, 0)
	};
}

/** Only the total of clicks by people. */
export async function sumClicks(scope: Scope, range: Range): Promise<number> {
	await upToDate();
	const { where, parameters } = conditionOf(scope, range);
	const [[total]] = await select<[number]>(
		`SELECT coalesce(sum(clicks), 0)::DOUBLE FROM ${countsToRead()} WHERE ${where}`,
		parameters
	);
	return total;
}

/** The clicks by people on some links of an organization. Those without any are left out. */
export async function clicksPerLink(
	organizationId: string,
	linkIds: string[]
): Promise<Map<string, number>> {
	if (linkIds.length === 0) return new Map();
	await upToDate();
	return new Map(
		await select<[string, number]>(
			`SELECT link_id, sum(clicks)::DOUBLE FROM ${countsToRead()}
			WHERE organization_id = $1 AND link_id IN (SELECT unnest($2::VARCHAR[]))
			GROUP BY link_id HAVING sum(clicks) > 0`,
			[organizationId, listValue(linkIds)]
		)
	);
}
