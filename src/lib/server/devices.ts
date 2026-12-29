import Bowser from 'bowser';

/** What someone clicked with. Each is '' if unknown. */
export type Device = { browser: string; os: string; device: string };

/** What is known from the headers about where a click came from. */
type Hints = NonNullable<ReturnType<typeof readHints>>;

/** bowser takes a name from any user agent, so only the ones it knows count, or anyone could make some up. */
const browsers = new Set(Object.values(Bowser.BROWSER_MAP));
const systems = new Set(Object.values(Bowser.OS_MAP));
const shortNames: Record<string, string> = {
	'Microsoft Edge': 'Edge',
	'Samsung Internet for Android': 'Samsung Internet',
	'NAVER Whale Browser': 'Whale'
};
/** Browsers that only the hints tell apart from Chrome, or that bowser doesn't look for there. */
const brands: Record<string, string> = {
	'Microsoft Edge': 'Edge',
	Opera: 'Opera',
	Brave: 'Brave',
	Vivaldi: 'Vivaldi',
	DuckDuckGo: 'DuckDuckGo',
	'Samsung Internet': 'Samsung Internet'
};
const platforms: Record<string, string> = {
	Android: 'Android',
	'Chrome OS': 'Chrome OS',
	'Chromium OS': 'Chrome OS',
	iOS: 'iOS',
	Linux: 'Linux',
	macOS: 'macOS',
	Windows: 'Windows'
};
/** Headers say nothing about pixels on a first visit, but these tell how large a display is. */
const devices: Record<string, string> = {
	mobile: 'Mobile',
	tablet: 'Tablet',
	desktop: 'Desktop',
	tv: 'TV'
};

/** Reads the `Sec-CH-UA` headers, which Chromium browsers send along with their user agent. */
export function readHints(headers: Headers) {
	const list = headers.get('sec-ch-ua');
	if (list === null) return null;
	return {
		brands: [...list.matchAll(/"((?:[^"\\]|\\.)*)"\s*;\s*v=/g)].map(([, brand]) => brand),
		platform: /^"(.*)"$/.exec(headers.get('sec-ch-ua-platform')?.trim() ?? '')?.[1] ?? '',
		mobile: headers.get('sec-ch-ua-mobile')?.trim() === '?1'
	};
}

/** Tells the browser, system and kind of device from a click's headers. */
export function deviceOf(userAgent: string | null, hints: Hints | null = null): Device {
	const known = parse(userAgent ?? '');
	if (!hints) return known;

	const brand = hints.brands.find((name) => Object.hasOwn(brands, name));
	const os = Object.hasOwn(platforms, hints.platform) ? platforms[hints.platform] : known.os;
	let { device } = known;
	if (hints.mobile) device = 'Mobile';
	// Tablets, and phones that ask for the desktop version of sites, pass for computers otherwise.
	else if (os === 'Android' && device === 'Desktop') device = 'Tablet';
	return { browser: brand ? brands[brand] : known.browser, os, device };
}

/** Many clicks share few user agents. Matters when a migration goes through all of them. */
const parsed = new Map<string, Device>();
const MAX_PARSED = 1000;

function parse(userAgent: string): Device {
	const known = parsed.get(userAgent);
	if (known) return known;

	const { browser, os, platform } = userAgent
		? Bowser.parse(userAgent)
		: { browser: {}, os: {}, platform: {} };
	const browserName = browser.name ?? '';
	const device = {
		browser: browsers.has(browserName) ? (shortNames[browserName] ?? browserName) : '',
		os: os.name !== undefined && systems.has(os.name) ? os.name : '',
		device: devices[platform.type ?? ''] ?? ''
	};
	if (parsed.size >= MAX_PARSED) parsed.clear();
	parsed.set(userAgent, device);
	return device;
}
