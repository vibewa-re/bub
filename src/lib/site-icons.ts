/** Where browsers can get the icons of the sites that links lead to. */
export const siteIconSources = ['duckduckgo', 'google', 'none'] as const;
export type SiteIconSource = (typeof siteIconSources)[number];

const services: Record<Exclude<SiteIconSource, 'none'>, (host: string) => string> = {
	duckduckgo: (host) => `https://icons.duckduckgo.com/ip3/${host}.ico`,
	google: (host) => `https://www.google.com/s2/favicons?sz=64&domain=${host}`
};

/** The address of the icon for a site, unless icons are off or the site isn't on the internet. */
export function siteIconUrl(site: string, source: SiteIconSource): string | undefined {
	if (source === 'none') return;
	const host = URL.parse(site)?.hostname ?? '';
	// Names inside a local network have no public icon, and nobody else needs to hear of them.
	const isPublic =
		/\.[a-z][a-z\d-]+$/i.test(host) &&
		!/\.(local|localhost|localdomain|internal|intranet|private|corp|home|home\.arpa|lan|test|onion)$/.test(
			host
		);
	return isPublic ? services[source](encodeURIComponent(host)) : undefined;
}
