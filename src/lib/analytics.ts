/** What the statistics can be narrowed down to, apart from the link and the domain. */
export const dimensionKeys = [
	'source',
	'utm_campaign',
	'utm_source',
	'utm_medium',
	'utm_term',
	'utm_content',
	'browser',
	'os',
	'device'
] as const;
export type Dimension = (typeof dimensionKeys)[number];

export type FilterKey = Dimension | 'link' | 'domain' | 'path';

/** The parts of the address that say what is shown. */
export const analyticsParameters: string[] = [
	'period',
	'link',
	'domain',
	'path',
	...dimensionKeys
] satisfies (FilterKey | 'period')[];

export type AnalyticsRow = {
	/** What to filter by to see only these clicks. */
	value: string;
	label: string;
	clicks: number;
	/** For a path that isn't one of the link's anymore. */
	removed?: boolean;
};

export type AnalyticsTable = {
	rows: AnalyticsRow[];
	/** Whether there are more rows than these. */
	more: boolean;
};

export const count = new Intl.NumberFormat('en');

/** What a missing value is called, by what is missing. */
export function labelOf(key: Dimension, value: string): string {
	if (value) return value;
	return key === 'source' ? 'Direct or unknown' : key.startsWith('utm_') ? 'None' : 'Unknown';
}
