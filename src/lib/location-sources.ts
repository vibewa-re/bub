/** Where bub can get the database from that tells where an IP address is. */
export const locationSources = ['dbip', 'maxmind', 'none'] as const;
export type LocationSource = (typeof locationSources)[number];

/** Both ask for this wherever their data is shown. */
export const locationCredits: Record<
	Exclude<LocationSource, 'none'>,
	{ name: string; text: string; url: string }
> = {
	dbip: { name: 'DB-IP', text: 'IP Geolocation by DB-IP', url: 'https://db-ip.com' },
	maxmind: {
		name: 'MaxMind',
		text: 'Includes GeoLite Data created by MaxMind',
		url: 'https://www.maxmind.com'
	}
};
