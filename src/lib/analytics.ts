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
	'device',
	'country',
	'region',
	'city'
] as const;
export type Dimension = (typeof dimensionKeys)[number];

export type FilterKey = Dimension | 'link' | 'domain' | 'path';

/** Only where a click came from and what it was made with have icons. */
export type IconKey = Exclude<Dimension, `utm_${string}`>;
export const hasIcon = (key: FilterKey): key is IconKey =>
	key !== 'link' && key !== 'domain' && key !== 'path' && !key.startsWith('utm_');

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
	if (value) {
		if (key === 'country') return countryName(value);
		if (key === 'region' || key === 'city') return placeName(value);
		return value;
	}
	return key === 'source' ? 'Direct or unknown' : key.startsWith('utm_') ? 'None' : 'Unknown';
}

const countryNames = new Intl.DisplayNames('en', { type: 'region' });

/** The name of a country by its code. */
export function countryName(code: string): string {
	// Anything else comes from an address that someone edited.
	return /^[A-Z]{2}$/.test(code) ? (countryNames.of(code) ?? code) : code;
}

/** A place as one would write it: `US|Oregon|Portland` is "Portland, Oregon, US". */
function placeName(value: string): string {
	const parts = value.split('|').filter(Boolean).reverse();
	// Such as Berlin, which is a city and a region.
	return parts.filter((part, index) => part !== parts[index - 1]).join(', ');
}
