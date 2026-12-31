import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { chartOf, filtersOf, statOf, tableOf } from './support/analytics.ts';
import { startInstance, type Instance, type Visitor } from './support/instance.ts';

const DAY = 86_400_000;
const HOUR = DAY / 24;

let bub: Instance;
let owner: Visitor;

beforeAll(async () => {
	bub = await startInstance();
	owner = await bub.signUp('Owner');
});
afterAll(async () => {
	await bub.stop();
});

let counter = 0;

/** An organization with a domain, which nothing else has clicks in. */
async function addOrganization() {
	const slug = await bub.createOrganization(owner, `Market ${++counter}`);
	return { slug, page: `/o/${slug}/analytics`, ...(await addDomain(slug)) };
}

async function addDomain(slug: string) {
	const hostname = `go${++counter}.localhost`;
	const reply = await owner.submit(`/o/${slug}/domains`, { hostname });
	return { hostname, domain: reply.location!.split('/').pop()! };
}

async function addLink(
	{ slug, domain }: { slug: string; domain: string },
	path = '/menu',
	destination = 'https://example.com/'
) {
	const reply = await owner.submit(`/o/${slug}/links/new`, { domain, destination, path });
	expect(reply.status).toBe(303);
	return bub.db
		.prepare('SELECT link_id FROM link_path WHERE domain_id = ? AND path = ?')
		.pluck()
		.get(domain, path.slice(1)) as string;
}

const get = async (target: string) => {
	const { status, body } = await owner.get(target);
	expect(status).toBe(200);
	return body;
};

const ago = (days: number) => Date.now() - days * DAY;

const chrome = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0';
const windows = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} Safari/537.36`;
const android = `Mozilla/5.0 (Linux; Android 10; K) ${chrome} Mobile Safari/537.36`;
const iphone =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const ipad =
	'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
/** Rare devices, which only a name in the user agent tells apart. */
const smartTv =
	'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36';
const fireTv =
	'Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7233) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/70.0.3538.110 Mobile Safari/537.36';
const chromecast = `Mozilla/5.0 (X11; Linux armv7l) ${chrome} Safari/537.36 CrKey/1.56.500000`;
const appleTv =
	'Mozilla/5.0 (AppleTV; U; CPU AppleTV OS 9_0 like Mac OS X; en_US) AppleWebKit/534.46.0 (KHTML, like Gecko)';
const appleWatch =
	'Mozilla/5.0 (Apple Watch; CPU Watch OS 10_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const galaxyWatch = `Mozilla/5.0 (Linux; Android 11; SM-R880) ${chrome} Safari/537.36`;
const playstation =
	'Mozilla/5.0 (PlayStation; PlayStation 5/2.26) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.0 Safari/605.1.15';
const quest = `Mozilla/5.0 (X11; Linux x86_64; Quest 2) ${chrome} VR Safari/537.36 OculusBrowser/24.0.0.0.39.268590806`;
const tesla =
	'Mozilla/5.0 (X11; GNU/Linux) AppleWebKit/601.1 (KHTML, like Gecko) Tesla QtCarBrowser Safari/601.1';
const hints = (brand: string, platform: string, mobile = false) => ({
	'sec-ch-ua': `"Chromium";v="142", "${brand}";v="142", "Not_A Brand";v="99"`,
	'sec-ch-ua-platform': `"${platform}"`,
	'sec-ch-ua-mobile': mobile ? '?1' : '?0'
});

describe('a click', () => {
	/** Opens a link and returns what is stored about that. */
	async function stored(
		options: Parameters<Instance['open']>[2],
		{ query = '', destination = 'https://example.com/' } = {}
	) {
		const org = await addOrganization();
		const link = await addLink(org, '/menu', destination);
		const reply = await bub.open(org.hostname, `/menu${query}`, options);
		expect(reply).toMatchObject({ status: 302, headers: { location: destination } });
		const [count] = await bub.inCounts(
			`SELECT *, bots::INTEGER AS bot FROM click_count WHERE link_id = '${link}'`
		);
		return count;
	}

	test.each([
		['Chrome on Windows', windows, {}, ['Chrome', 'Windows', 'Desktop']],
		['Safari on an iPhone', iphone, {}, ['Safari', 'iOS', 'Mobile']],
		['Safari on an iPad', ipad, {}, ['Safari', 'iOS', 'Tablet']],
		['Edge', `${windows} Edg/142.0.0.0`, {}, ['Edge', 'Windows', 'Desktop']],
		['a phone', android, hints('Google Chrome', 'Android', true), ['Chrome', 'Android', 'Mobile']],
		['Brave, by its hint', windows, hints('Brave', 'Windows'), ['Brave', 'Windows', 'Desktop']],
		['a hinted system', windows, hints('Opera', 'macOS'), ['Opera', 'macOS', 'Desktop']],
		[
			'a tablet that asks for desktop sites',
			`Mozilla/5.0 (X11; Linux x86_64) ${chrome} Safari/537.36`,
			hints('Google Chrome', 'Android'),
			['Chrome', 'Android', 'Tablet']
		],
		['unknown software', 'Mozilla/5.0 Something/1.0', {}, ['', '', '']],
		['a smart TV', smartTv, {}, ['Tizen', 'Tizen', 'TV']],
		['a Fire TV', fireTv, {}, ['Chrome', 'Android', 'TV']],
		['a Chromecast', chromecast, {}, ['Chrome', 'Linux', 'TV']],
		['an Apple TV', appleTv, {}, ['Safari', '', 'TV']],
		['an Apple Watch', appleWatch, {}, ['Safari', '', 'Watch']],
		['a Galaxy Watch', galaxyWatch, {}, ['Chrome', 'Android', 'Watch']],
		['a PlayStation', playstation, {}, ['Safari', '', 'Console']],
		['a headset', quest, {}, ['Chrome', 'Linux', 'VR']],
		['a car', tesla, {}, ['Safari', 'Linux', 'Car']],
		[
			// A TV sends the hints of the phone its system comes from.
			'a TV that hints it is a phone',
			fireTv,
			hints('Google Chrome', 'Android', true),
			['Chrome', 'Android', 'TV']
		],
		['made-up hints', windows, hints('<b>x</b>', 'Nonsense'), ['Chrome', 'Windows', 'Desktop']],
		['broken hints', windows, { 'sec-ch-ua': '"' }, ['Chrome', 'Windows', 'Desktop']]
	])('knows %s', async (_, userAgent, headers, [browser, os, device]) => {
		expect(await stored({ userAgent, headers })).toMatchObject({ bot: 0, browser, os, device });
	});

	test('keeps the campaign from the short link, or else from the destination', async () => {
		const destination = 'https://example.com/?utm_campaign=winter&utm_source=site';
		const query = '?utm_source=poster&utm_medium=%20pri%1Fnt%0A&utm_term=&other=1';
		expect(await stored({}, { query, destination })).toMatchObject({
			utm_source: 'poster',
			utm_medium: 'print',
			utm_campaign: 'winter',
			utm_term: '',
			utm_content: ''
		});
	});

	test('keeps only the start of an endless campaign', async () => {
		expect(await stored({}, { query: `?utm_campaign=${'x'.repeat(5000)}` })).toMatchObject({
			utm_campaign: 'x'.repeat(200)
		});
	});

	test('through a password form keeps the campaign too', async () => {
		const org = await addOrganization();
		await owner.submit(`/o/${org.slug}/links/new`, {
			domain: org.domain,
			destination: 'https://example.com/',
			path: '/menu',
			password: 'secret'
		});
		await bub.open(org.hostname, '/menu?utm_campaign=winter', { form: { password: 'secret' } });
		expect(tableOf(await get(org.page), 'Campaign')).toEqual(['winter: 1']);
	});

	test('by a bot is redirected, but only counted as one left out', async () => {
		const org = await addOrganization();
		const link = await addLink(org);
		const bots = [
			null,
			'curl/8.19.0',
			'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
			'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
			'WhatsApp/2.24.6.77 A',
			'TelegramBot (like TwitterBot)',
			'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
			'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
			'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)',
			'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
			'Mastodon/4.5.0 (http.rb/5.3.1; +https://mastodon.social/)',
			'Bluesky Cardyb/1.1; +mailto:support@bsky.app',
			'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/142.0.0.0 Safari/537.36',
			'Dalvik/2.1.0 (Linux; U; Android 15; Pixel 9)',
			'python-requests/2.32.3',
			'Go-http-client/2.0'
		];
		for (const userAgent of bots) {
			const { status } = await bub.open(org.hostname, '/menu', { userAgent });
			expect(status, `redirecting ${userAgent}`).toBe(302);
		}
		await bub.open(org.hostname, '/menu', {
			userAgent: windows,
			headers: hints('HeadlessChrome', 'Linux')
		});
		expect(await get(org.page)).toContain('No clicks yet');

		await bub.open(org.hostname, '/menu');
		const body = await get(org.page);
		expect(statOf(body, 'Clicks')).toBe('1');
		expect(statOf(body, 'Bots left out')).toBe(String(bots.length + 1));
		const listed = (await get(`/o/${org.slug}`)).split('<li').find((item) => item.includes(link));
		expect(listed).toMatch(/>\s*1\s*<span class="sr-only">click<\/span>/);
	});

	test('in a browser built into an app is one of a person', async () => {
		const org = await addOrganization();
		await addLink(org);
		const apps = [
			'Mozilla/5.0 (Linux; Android 16; SM-A075M Build/BP4A.251205.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/159.0.8154.107 Mobile Safari/537.36 TwitterAndroid/12.52.0-prod.01 (312520001-r-01) SM-A075M/16 (samsung;SM-A075M;samsung;a07ub;0;;1;2015)',
			'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 370.0.0.26.81 (iPhone15,2; iOS 18_3; en_US; en; scale=3.00; 1179x2556; 698600513)',
			'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22D60 [FBAN/FBIOS;FBAV/500.0.0.50.107;FBBV/698600513;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/18.3;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5]'
		];
		for (const userAgent of apps) await bub.open(org.hostname, '/menu', { userAgent });
		expect(statOf(await get(org.page), 'Clicks')).toBe(String(apps.length));
	});

	test('on a page loaded in advance counts only once someone opens it', async () => {
		const org = await addOrganization();
		await addLink(org);
		for (const purpose of ['prefetch', 'prefetch;prerender']) {
			const guess = await bub.open(org.hostname, '/menu', { headers: { 'sec-purpose': purpose } });
			expect(guess.status).toBe(503);
			expect(guess.headers['cache-control']).toBe('no-store');
		}
		expect(await get(org.page)).toContain('No clicks yet');
		await bub.open(org.hostname, '/menu');
		expect(statOf(await get(org.page), 'Clicks')).toBe('1');
	});
});

describe('the analytics of an organization', () => {
	test('cover all of its links, and no others', async () => {
		const org = await addOrganization();
		const second = await addDomain(org.slug);
		const menu = await addLink(org);
		const food = await addLink({ ...org, ...second }, '/food');
		const other = await addOrganization();
		bub.addClicks(await addLink(other), [{ at: ago(0) }]);
		bub.addClicks(menu, [
			{ at: ago(0), referrer: 'https://example.org/a', browser: 'Chrome', device: 'Mobile' },
			{ at: ago(1), referrer: 'https://example.org/b', browser: 'Chrome', device: 'Desktop' },
			{ at: ago(2), campaign: 'winter' }
		]);
		bub.addClicks(food, [{ at: ago(0), path: 'food', os: 'Linux' }]);

		const body = await get(org.page);
		expect(statOf(body, 'Clicks')).toBe('4');
		expect(statOf(body, 'Links clicked')).toBe('2');
		expect(chartOf(body)).toMatchObject({ unit: 'day', highest: 2 });
		expect(chartOf(body).clicks.slice(-4)).toEqual([0, 1, 1, 2]);
		expect(tableOf(body, 'Short link')).toEqual([
			`${org.hostname}/menu: 3`,
			`${second.hostname}/food: 1`
		]);
		expect(tableOf(body, 'Came from')).toEqual(['Direct or unknown: 2', 'example.org: 2']);
		expect(tableOf(body, 'Campaign')).toEqual(['winter: 1']);
		expect(tableOf(body, 'Browser')).toEqual(['Unknown: 2', 'Chrome: 2']);
		expect(tableOf(body, 'Operating system')).toEqual(['Unknown: 3', 'Linux: 1']);
		expect(tableOf(body, 'Device')).toEqual(['Unknown: 2', 'Desktop: 1', 'Mobile: 1']);

		const onDomain = await get(`${org.page}?domain=${second.hostname}`);
		expect(filtersOf(onDomain)).toEqual([`Domain: ${second.hostname}`]);
		expect(tableOf(onDomain, 'Short link')).toEqual([`${second.hostname}/food: 1`]);

		const onLink = await get(`${org.page}?link=${menu}&browser=Chrome&source=example.org`);
		expect(filtersOf(onLink)).toEqual([
			`Link: ${org.hostname}/menu`,
			'Source: example.org',
			'Browser: Chrome'
		]);
		expect(statOf(onLink, 'Clicks')).toBe('2');
		expect(statOf(onLink, 'Bots left out')).toBeUndefined();
		expect(tableOf(onLink, 'Short link')).toEqual([]);
		expect(tableOf(onLink, 'Path')).toEqual(['/menu: 2']);

		// Without a value, a filter is for what is unknown.
		expect(statOf(await get(`${org.page}?source=`), 'Clicks')).toBe('2');

		const foreign = await owner.get(`${other.page}?link=${menu}`);
		expect(foreign.status).toBe(404);
	});

	test('say so without any clicks, or without any in the period or for the filters', async () => {
		const org = await addOrganization();
		expect(await get(org.page)).toContain('No clicks yet');
		const link = await addLink(org);
		expect(await get(org.page)).toContain('No clicks yet');

		bub.addClicks(link, [{ at: ago(20) }]);
		const week = await get(`${org.page}?period=7d`);
		expect(week).not.toContain('No clicks yet');
		expect(statOf(week, 'Clicks')).toBe('0');
		expect(week).toMatch(/No clicks\s+in this period/);
		expect(await get(`${org.page}?browser=Nope`)).toContain('match these filters');
	});

	test('compare a period to the one before', async () => {
		const org = await addOrganization();
		const link = await addLink(org);
		bub.addClicks(link, [
			...Array.from({ length: 3 }, () => ({ at: ago(1) })),
			...Array.from({ length: 2 }, () => ({ at: ago(8) })),
			{ at: ago(20) }
		]);
		const change = async (period: string) =>
			/title="Compared to the same time before".*?(Up|Down)<\/span>.*?(\d+%)/s
				.exec(await get(`${org.page}?period=${period}`))
				?.slice(1);
		expect(await change('7d')).toEqual(['Up', '50%']);
		expect(await change('30d')).toBeUndefined();
		expect(await change('all')).toBeUndefined();

		// Not with a period before that the clicks only cover a part of.
		const young = await addOrganization();
		bub.addClicks(await addLink(young), [{ at: ago(1) }, { at: ago(1) }, { at: ago(8) }]);
		expect(await get(`${young.page}?period=7d`)).not.toContain('Compared to the same time before');
	});

	test('can be per hour and per month', async () => {
		const org = await addOrganization();
		const link = await addLink(org);
		bub.addClicks(link, [
			{ at: Date.now() },
			{ at: Date.now() - 23 * HOUR },
			{ at: Date.now() - 24 * HOUR },
			{ at: ago(200) },
			{ at: ago(200) },
			{ at: ago(400) }
		]);
		const few = chartOf(await get(`${org.page}?period=6h`));
		expect(few).toMatchObject({ unit: 'hour', clicks: [0, 0, 0, 0, 0, 1] });

		const hours = chartOf(await get(`${org.page}?period=24h`));
		expect(hours).toMatchObject({ unit: 'hour', highest: 1 });
		expect(hours.clicks).toHaveLength(24);
		expect([hours.clicks[0], hours.clicks[23]]).toEqual([1, 1]);

		const year = chartOf(await get(`${org.page}?period=12mo`));
		expect(year.unit).toBe('month');
		expect(year.clicks).toHaveLength(12);

		const month = (days: number) =>
			new Date(ago(days)).toLocaleDateString('en', {
				timeZone: 'UTC',
				month: 'short',
				year: 'numeric'
			});
		const all = chartOf(await get(`${org.page}?period=all`));
		expect(all).toMatchObject({ unit: 'month', first: month(400), last: month(0) });
		expect(all.clicks.reduce((sum, clicks) => sum + clicks)).toBe(6);

		const usual = chartOf(await get(org.page));
		expect(usual.clicks).toHaveLength(30);
		expect(chartOf(await get(`${org.page}?period=nonsense`))).toEqual(usual);
	});

	test('can be of chosen days', async () => {
		const org = await addOrganization();
		const link = await addLink(org);
		bub.addClicks(link, [
			{ at: ago(0) },
			{ at: ago(3) },
			{ at: ago(4) },
			{ at: ago(4) },
			{ at: ago(5) },
			{ at: ago(6) },
			{ at: ago(200) }
		]);
		const day = (days: number) => new Date(ago(days)).toISOString().slice(0, 10);
		const of = (from: string, to: string) => get(`${org.page}?from=${from}&to=${to}`);

		// Both the first and the last day count, and the two days before are what they compare to.
		const two = await of(day(4), day(3));
		expect(chartOf(two)).toMatchObject({ unit: 'day', clicks: [2, 1] });
		expect(two).toMatch(/title="Compared to the same time before".*?Up<\/span>.*?50%/s);

		const one = chartOf(await of(day(4), day(4)));
		expect(one.unit).toBe('hour');
		expect(one.clicks).toHaveLength(24);
		expect(one.clicks.reduce((sum, clicks) => sum + clicks)).toBe(2);

		// Half a year is per week, from Monday on, and counts nothing from before the first day.
		const weeks = chartOf(await of('2026-01-07', '2026-07-05'));
		expect(weeks).toMatchObject({ unit: 'week', first: 'Jan 5', last: 'Jun 29' });
		expect(weeks.clicks).toHaveLength(26);
		expect(chartOf(await of(day(92), day(0))).unit).toBe('week');
		expect(chartOf(await of(day(91), day(0))).unit).toBe('day');
		const long = chartOf(await of(day(201), day(0)));
		expect(long.clicks.reduce((sum, clicks) => sum + clicks)).toBe(7);
		expect(chartOf(await of(day(400), day(0))).unit).toBe('month');
		// Days that are yet to come are left out.
		expect(chartOf(await of(day(3), '9999-12-31')).clicks).toEqual([1, 0, 0, 1]);

		const usual = chartOf(await get(org.page));
		for (const [from, to] of [
			[day(3), day(4)],
			['9999-01-01', '9999-01-02'],
			['2026-02-31', day(0)],
			['nonsense', day(0)],
			[day(3), '']
		]) {
			expect(chartOf(await of(from, to)), `from ${from} to ${to}`).toEqual(usual);
		}
	});

	test('list no more than a hundred sources, and say so', async () => {
		const org = await addOrganization();
		const sites = Array.from({ length: 105 }, (_, index) => ({
			at: ago(0),
			referrer: `https://site${index}.example/`
		}));
		bub.addClicks(await addLink(org), [...sites, ...sites.slice(0, 3)]);
		const body = await get(org.page);
		expect(tableOf(body, 'Came from').slice(0, 4)).toEqual([
			'site0.example: 2',
			'site1.example: 2',
			'site2.example: 2',
			'site10.example: 1'
		]);
		expect(body).toContain('Show all');
	});
});

describe("a link's own page", () => {
	test('counts per path and site, but no previews by HEAD', async () => {
		const org = await addOrganization();
		const link = await addLink(org);
		const edit = `/o/${org.slug}/links/${link}`;
		const form = new URLSearchParams([
			['destination', 'https://example.com/'],
			['path', '/menu'],
			['path', '/food']
		]);
		expect((await owner.submit(`${edit}?/save`, form)).status).toBe(200);

		await bub.open(org.hostname, '/menu', { referrer: 'https://www.example.org/some/page' });
		await bub.open(org.hostname, '/menu/', { referrer: 'https://example.org/' });
		await bub.open(org.hostname, '/food', { referrer: 'not a url' });
		await bub.open(org.hostname, '/food', { method: 'HEAD' });
		await bub.open(org.hostname, '/nope');
		bub.addClicks(link, [{ at: ago(3), path: 'gone' }]);

		const body = await get(edit);
		expect(statOf(body, 'Clicks')).toBe('4');
		expect(statOf(body, 'Links clicked')).toBeUndefined();
		expect(tableOf(body, 'Path')).toEqual(['/menu: 2', '/food: 1', '/gone (removed): 1']);
		expect(tableOf(body, 'Came from')).toEqual(['Direct or unknown: 2', 'example.org: 2']);

		const food = await get(`${edit}?path=${encodeURIComponent(`${org.hostname}/food`)}`);
		expect(filtersOf(food)).toEqual([`Path: ${org.hostname}/food`]);
		expect(statOf(food, 'Clicks')).toBe('1');
	});

	test('ignores filters for other links and domains', async () => {
		const org = await addOrganization();
		const menu = await addLink(org);
		const food = await addLink(org, '/food');
		bub.addClicks(menu, [{ at: ago(0) }]);
		const body = await get(`/o/${org.slug}/links/${menu}?link=${food}&domain=other.localhost`);
		expect(statOf(body, 'Clicks')).toBe('1');
		expect(filtersOf(body)).toEqual([]);
		expect(await get(`/o/${org.slug}/links/${food}`)).toContain('No clicks yet');
	});
});
