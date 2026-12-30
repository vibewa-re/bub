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
/** What bowser settles on, by the kind of screen it reads from a user agent. That is all most clicks tell. */
const devices: Record<string, string> = {
	mobile: 'Mobile',
	tablet: 'Tablet',
	desktop: 'Desktop',
	tv: 'TV'
};
/**
 * Devices rare enough to pass for the phone or the computer they run the system of, and that only a
 * name in the user agent gives away. The names, and what gives them away, come from ua-parser-js,
 * which reads the same user agents. These are tried before what bowser settles on, and in this
 * order, so a watch is not taken for the phone whose system it runs.
 */
const rare: [RegExp, string][] = [
	[
		/watch ?os|wear ?os|apple watch|(?:pixel|zen|gear|oppo|oneplus|smart)[- ]?watch|\bsm-[lr]\d\d|moto ?360|\bpebble\b/i,
		'Watch'
	],
	[/\bplaystation\b|\bxbox\b|steam ?deck|\bnintendo\b|\bouya\b|retroid pocket/i, 'Console'],
	[/oculusbrowser|\bquest\b|mobile vr; ?rv|pico [\w ]+ os\d|\bglass \d/i, 'VR'],
	[
		/smart-?tv|hbbtv|netcast|crkey|\broku|appletv|android ?tv|google ?tv|bravia|aquos|vizio|portaltv|shield \w* ?tv|\bmi(?:tv|box)|philips[\w ]*tv|droid .+?aft\w{2}/i,
		'TV'
	],
	// What ua-parser-js calls embedded, of which only the cars open a link.
	[/tesla|qtcarbrowser|android automotive/i, 'Car']
];
/** What the hints of a phone or a computer would otherwise make these into. */
const rares = new Set(rare.map(([, name]) => name));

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
	if (!rares.has(device)) {
		if (hints.mobile) device = 'Mobile';
		// Tablets, and phones that ask for the desktop version of sites, pass for computers otherwise.
		else if (os === 'Android' && device === 'Desktop') device = 'Tablet';
	}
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
		device: rareOf(userAgent) || devices[platform.type ?? ''] || ''
	};
	if (parsed.size >= MAX_PARSED) parsed.clear();
	parsed.set(userAgent, device);
	return device;
}

/** The rare device a user agent names, if it names one. */
function rareOf(userAgent: string): string {
	return rare.find(([names]) => names.test(userAgent))?.[1] ?? '';
}
