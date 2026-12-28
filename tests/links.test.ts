import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { siteIconUrl } from '../src/lib/site-icons.ts';
import { completeUrl } from '../src/lib/web-url.ts';
import { startInstance, type Instance, type Visitor } from './support/instance.ts';

let bub: Instance;
let owner: Visitor;

const DAY = 86_400_000;

beforeAll(async () => {
	bub = await startInstance();
	owner = await bub.signUp('Owner');
	await bub.createOrganization(owner, 'Market');
});
afterAll(() => bub.stop());

let counter = 0;

/** Adds a domain that no other test uses. */
async function addDomain() {
	const hostname = `go${++counter}.localhost`;
	const reply = await owner.submit('/o/market/domains', { hostname });
	expect(reply.status).toBe(303);
	return { hostname, id: reply.location!.split('/').pop()! };
}

type LinkFields = { destination?: string; paths?: string[]; indexable?: boolean };

function linkForm({ destination = 'https://example.com/', paths = ['/'], indexable }: LinkFields) {
	const form = new URLSearchParams({ destination });
	for (const path of paths) form.append('path', path);
	if (indexable) form.set('indexable', 'on');
	return form;
}

function submitLink(domain: string, fields: LinkFields) {
	const form = linkForm(fields);
	form.set('domain', domain);
	return owner.submit('/o/market/links/new', form);
}

/** Creates a link and returns the address of its page. */
async function addLink(domain: string, fields: LinkFields): Promise<string> {
	expect((await submitLink(domain, fields)).status).toBe(303);
	return `/o/market/links/${idOfNewestLink()}`;
}

const idOfNewestLink = () =>
	bub.db.prepare('SELECT id FROM link ORDER BY rowid DESC LIMIT 1').pluck().get() as string;

/** The table rows on a page, as "first cell: second cell". */
async function rows(target: string): Promise<string[]> {
	const { status, body } = await owner.get(target);
	expect(status).toBe(200);
	return [...body.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].map(([, row]) =>
		[...row.matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/gs)]
			.map(([, cell]) => cell.replace(/<!--.*?-->/g, '').trim())
			.join(': ')
	);
}

test.each([
	['example.com:8080/a', 'https://example.com:8080/a'],
	['tel:5550100', 'tel:5550100'],
	['mailto:hi@example.com', 'mailto:hi@example.com'],
	['mailto:123@example.com', 'mailto:123@example.com']
])('typing %s means %s', (typed, meant) => {
	expect(completeUrl(typed)).toBe(meant);
});

describe('a short link', () => {
	test.each([
		{ path: '/menu', visited: '/menu' },
		{ path: '/menu', visited: '/menu/' },
		{ path: '/menu', visited: '/menu?utm_source=poster' },
		{ path: 'café', visited: '/caf%C3%A9' },
		{ path: '/2026/winter', visited: '/2026/winter' },
		{ path: '/', visited: '/' }
	])('at $path answers $visited', async ({ path, visited }) => {
		const { hostname, id } = await addDomain();
		await addLink(id, { destination: 'https://example.com/a?b=1&c=2#d', paths: [path] });

		expect(await bub.open(hostname, visited)).toMatchObject({
			status: 302,
			headers: { location: 'https://example.com/a?b=1&c=2#d' }
		});
	});

	test.each([
		{
			destination: 'mailto:hi@example.com?subject=Hello there',
			leadsTo: 'mailto:hi@example.com?subject=Hello%20there'
		},
		{ destination: 'TEL:+1 555-0100', leadsTo: 'tel:+1555-0100' }
	])('can lead to $destination', async ({ destination, leadsTo }) => {
		const { hostname, id } = await addDomain();
		await addLink(id, { destination, paths: ['/contact'] });
		expect(await bub.open(hostname, '/contact')).toMatchObject({
			status: 302,
			headers: { location: leadsTo }
		});
	});

	test('answers whatever the port and case of the domain', async () => {
		const { hostname, id } = await addDomain();
		await addLink(id, { paths: ['/'] });

		expect(await bub.open(`${hostname.toUpperCase()}:8080`, '/')).toMatchObject({ status: 302 });
	});

	test('tells search engines whether to index it', async () => {
		const { hostname, id } = await addDomain();
		await addLink(id, { paths: ['/hidden'] });
		await addLink(id, { paths: ['/listed'], indexable: true });

		expect((await bub.open(hostname, '/hidden')).headers['x-robots-tag']).toBe('noindex');
		expect((await bub.open(hostname, '/listed')).headers['x-robots-tag']).toBe('all');
	});

	test('keeps its clicks when an alias is replaced, and frees the old path', async () => {
		const { hostname, id } = await addDomain();
		const link = await addLink(id, { paths: ['/menu', '/food'] });
		await bub.open(hostname, '/food');

		const saved = await owner.submit(
			`${link}?/save`,
			linkForm({ destination: 'https://example.com/v2', paths: ['/menu', '/eat'] })
		);
		expect(saved.status).toBe(200);

		expect((await bub.open(hostname, '/eat')).headers.location).toBe('https://example.com/v2');
		expect(await bub.open(hostname, '/food')).toMatchObject({ status: 404 });
		expect(await rows(link)).toContain('/food (removed): 1');
		expect((await submitLink(id, { paths: ['/food'] })).status).toBe(303);
	});

	test("doesn't work while it is archived, but keeps its path", async () => {
		const { hostname, id } = await addDomain();
		const link = await addLink(id, { paths: ['/menu', '/food'] });
		// Not even the expiration URL is used.
		bub.db
			.prepare("UPDATE link SET expires_at = 1, expired_url = 'https://over.example/' WHERE id = ?")
			.run(link.split('/').pop());
		expect(await bub.open(hostname, '/menu')).toMatchObject({ status: 302 });

		await owner.submit(`${link}?/archive`);
		for (const path of ['/menu', '/food']) {
			expect(await bub.open(hostname, path)).toMatchObject({ status: 404 });
		}
		expect((await owner.get(link)).body).toContain('Archived');
		expect(await submitLink(id, { paths: ['/menu'] })).toMatchObject({ status: 400 });

		await owner.submit(`${link}?/unarchive`);
		expect(await bub.open(hostname, '/menu')).toMatchObject({ status: 302 });
	});

	test('stops working once it or its domain is deleted', async () => {
		const { hostname, id } = await addDomain();
		const link = await addLink(id, { paths: ['/one'] });
		await addLink(id, { paths: ['/two'] });

		await owner.submit(`${link}?/delete`);
		expect(await bub.open(hostname, '/one')).toMatchObject({ status: 404 });
		expect(await bub.open(hostname, '/two')).toMatchObject({ status: 302 });

		await owner.submit(`/o/market/domains/${id}?/delete`);
		expect(await bub.open(hostname, '/two')).toMatchObject({ status: 404 });
	});

	test("can't take a path of another link on the same domain", async () => {
		const first = await addDomain();
		const second = await addDomain();
		const paths = ['/new', '/food'];
		await addLink(first.id, { destination: 'https://example.com/1', paths: ['/menu', '/food'] });

		expect(await submitLink(first.id, { paths })).toMatchObject({ status: 400 });
		expect(await bub.open(first.hostname, '/new')).toMatchObject({ status: 404 });
		expect((await bub.open(first.hostname, '/food')).headers.location).toBe(
			'https://example.com/1'
		);
		expect(await submitLink(second.id, { paths })).toMatchObject({ status: 303 });
	});

	test.each([
		{ destination: 'javascript:alert(1)' },
		{ destination: 'example.com' },
		{ destination: 'mailto:' },
		{ destination: 'tel:nobody' },
		{ paths: [''] },
		{ paths: ['/a?b'] },
		{ paths: ['/a/../b'] },
		{ paths: ['/fine', '/not fine'] }
	])("can't be created with %o", async (fields) => {
		const { id } = await addDomain();
		const before = idOfNewestLink();
		expect(await submitLink(id, fields)).toMatchObject({ status: 400 });
		expect(idOfNewestLink()).toBe(before);
	});
});

describe('the links page', () => {
	/** Creates an organization with a domain, and links on it from oldest to newest. */
	async function organizationWith(links: { paths: string[]; destination?: string }[]) {
		const name = `Searched${++counter}`;
		const slug = await bub.createOrganization(owner, name);
		const hostname = `${name.toLowerCase()}.localhost`;
		const reply = await owner.submit(`/o/${slug}/domains`, { hostname });
		const domain = reply.location!.split('/').pop()!;
		const insertLink = bub.db.prepare(
			'INSERT INTO link (id, domain_id, destination, created_at) VALUES (?, ?, ?, ?)'
		);
		const insertPath = bub.db.prepare('INSERT INTO link_path VALUES (?, ?, ?, ?)');
		bub.db.transaction(() => {
			links.forEach(({ paths, destination = 'https://example.com/' }, index) => {
				const id = `${slug}-${index}`;
				// Pairs share a moment, as links created by a script could.
				insertLink.run(id, domain, destination, Math.floor(index / 2));
				paths.forEach((path, position) => insertPath.run(domain, path, id, position));
			});
		})();

		return {
			hostname,
			/** The main paths listed for a query, and the text around them. */
			list: async (query = '') => {
				const { status, body } = await owner.get(`/o/${slug}${query}`);
				expect(status).toBe(200);
				const paths = [...body.matchAll(/aria-label="Copy [^/"]+\/([^"]*)"/g)].map(
					([, path]) => path
				);
				return {
					paths,
					body,
					position: /Page (?:<!--.*?-->)*(\d+)(?:<!--.*?-->)* of (?:<!--.*?-->)*(\d+)/
						.exec(body)
						?.slice(1)
						.map(Number),
					previous: /href="([^"]*)" rel="prev"/.exec(body)?.[1].replaceAll('&amp;', '&'),
					next: /href="([^"]*)" rel="next"/.exec(body)?.[1].replaceAll('&amp;', '&')
				};
			}
		};
	}

	test('finds links by path, alias, domain and destination', async () => {
		const { hostname, list } = await organizationWith([
			{ paths: ['menu', 'food/Lunch'], destination: 'https://shop.example/Winter?a=100%25' },
			{ paths: ['café'], destination: 'https://other.example/' },
			{ paths: ['a_b'], destination: 'https://other.example/x' },
			{ paths: [''], destination: 'https://home.example/' }
		]);
		const search = async (text: string) =>
			(await list(`?q=${encodeURIComponent(text)}`)).paths.sort();

		expect(await search('MENU')).toEqual(['menu']);
		expect(await search('lunch')).toEqual(['menu']);
		expect(await search('  winter ')).toEqual(['menu']);
		expect(await search('https://other.example')).toEqual(['a_b', 'café']);
		expect(await search(hostname)).toHaveLength(4);
		expect(await search(`https://${hostname}/caf%C3%A9`)).toEqual(['café']);
		expect(await search(`${hostname}/menu`)).toEqual(['menu']);
		// These mean something to SQL's LIKE or to URLs, but are plain text here.
		expect(await search('%')).toEqual(['menu']);
		expect(await search('a_b')).toEqual(['a_b']);
		expect(await search('m_nu')).toEqual([]);
		expect(await search("'")).toEqual([]);
	});

	test('says when nothing matches, and keeps the search in its field', async () => {
		const { list } = await organizationWith([{ paths: ['menu'] }]);
		const { paths, body } = await list('?q=%22%3Cb%3Enope');
		expect(paths).toEqual([]);
		expect(body).toContain('value="&quot;&lt;b>nope"');
		expect(body).toMatch(/No\s+(<!--.*?-->)*links match/);
		expect(body).not.toContain('No links yet.');
		expect((await list('?q=')).paths).toEqual(['menu']);
	});

	test("doesn't find links of other organizations", async () => {
		await organizationWith([{ paths: ['secret-plan'] }]);
		const { list } = await organizationWith([{ paths: ['menu'] }]);
		expect((await list('?q=secret')).paths).toEqual([]);
	});

	test('shows every link once across its pages, newest first', async () => {
		const names = Array.from({ length: 53 }, (_, index) => `link-${index}`);
		const { list } = await organizationWith(names.map((name) => ({ paths: [name, `x${name}`] })));

		const first = await list();
		expect(first).toMatchObject({ position: [1, 3], previous: undefined });
		const second = await list(first.next!.replace(/^[^?]*/, ''));
		expect(second.position).toEqual([2, 3]);
		const third = await list(second.next!.replace(/^[^?]*/, ''));
		expect(third).toMatchObject({ position: [3, 3], next: undefined });

		expect([first, second, third].map(({ paths }) => paths.length)).toEqual([25, 25, 3]);
		const all = [first, second, third].flatMap(({ paths }) => paths);
		expect(new Set(all)).toEqual(new Set(names));
		expect(first.paths[0]).toBe('link-52');
		expect(third.paths.at(-1)).toMatch(/^link-[01]$/);
	});

	test('narrows the links down to a domain, also while searching and paging', async () => {
		const slug = await bub.createOrganization(owner, `Filtered${++counter}`);
		const hosts = [`left${counter}.localhost`, `right${counter}.localhost`];
		for (const hostname of hosts) {
			const reply = await owner.submit(`/o/${slug}/domains`, { hostname });
			const domain = reply.location!.split('/').pop()!;
			bub.db.transaction(() => {
				for (let index = 0; index < 30; index++) {
					const id = `${hostname}-${index}`;
					bub.db
						.prepare('INSERT INTO link (id, domain_id, destination) VALUES (?, ?, ?)')
						.run(id, domain, 'https://example.com/');
					bub.db.prepare('INSERT INTO link_path VALUES (?, ?, ?, 0)').run(domain, `n${index}`, id);
				}
			})();
		}
		const list = async (query: string) => {
			const { body } = await owner.get(`/o/${slug}?${query}`);
			return {
				body,
				names: [...body.matchAll(/aria-label="Copy ([^"]*)"/g)].map(([, name]) => name)
			};
		};

		const first = await list(`domain=${hosts[0]}`);
		expect(first.names).toHaveLength(25);
		expect(first.names.every((name) => name.startsWith(`${hosts[0]}/`))).toBe(true);
		expect(first.body).toContain(`domain=${hosts[0]}&amp;page=2`);
		expect((await list(`domain=${hosts[0]}&page=2`)).names).toHaveLength(5);
		expect((await list(`domain=${hosts[1]}&q=n29`)).names).toEqual([`${hosts[1]}/n29`]);
		expect((await list('domain=go1.localhost')).names).toEqual([]);

		// The link counts on the domains page lead here.
		const domains = await owner.get(`/o/${slug}/domains`);
		for (const hostname of hosts) {
			const [, href] = domains.body.match(`href="([^"]*[?]domain=${hostname})"`)!;
			const { pathname } = new URL(href, `http://bub/o/${slug}/domains`);
			expect(pathname).toBe(`/o/${slug}`);
		}
	});

	test('narrows the links down to who made them', async () => {
		const { list } = await organizationWith([{ paths: ['mine'] }, { paths: ['theirs'] }]);
		const other = await bub.signUp(`Maker${++counter}`);
		expect(await other.isSignedIn()).toBe(true);
		const [me, them] = [bub.userId('Owner'), bub.userId(`Maker${counter}`)];
		const setCreator = bub.db.prepare(
			'UPDATE link SET created_by = ? WHERE id = (SELECT link_id FROM link_path WHERE path = ?)'
		);
		setCreator.run(me, 'mine');
		setCreator.run(them, 'theirs');

		expect((await list(`?creator=${them}`)).paths).toEqual(['theirs']);
		expect((await list(`?creator=${me}&q=theirs`)).paths).toEqual([]);
		expect((await list('?creator=nobody')).paths).toEqual([]);
	});

	test('keeps the search while paging', async () => {
		const { list } = await organizationWith(
			Array.from({ length: 60 }, (_, index) => ({
				paths: [`p${index}`],
				destination: index % 2 ? 'https://example.com/?a&b' : 'https://example.com/'
			}))
		);
		const first = await list('?q=a%26b');
		expect(first.position).toEqual([1, 2]);
		const second = await list(first.next!.replace(/^[^?]*/, ''));
		expect(second.position).toEqual([2, 2]);
		expect(second.paths).toHaveLength(5);
		expect(second.previous).toContain('q=a%26b&page=1');
	});

	test('falls back to a page that exists', async () => {
		const { list } = await organizationWith(
			Array.from({ length: 26 }, (_, index) => ({ paths: [`p${index}`] }))
		);
		for (const page of ['0', '-3', 'x', '', '1.9']) {
			expect((await list(`?page=${page}`)).position, page).toEqual([1, 2]);
		}
		for (const page of ['3', '99999999999999999999', 'Infinity']) {
			expect((await list(`?page=${page}`)).position, page).toEqual([2, 2]);
		}
	});

	test('has no pages for a few links', async () => {
		const { list } = await organizationWith([{ paths: ['menu'] }]);
		expect((await list()).position).toBeUndefined();
	});
});

describe('an address without a link', () => {
	test('shows the page chosen for its domain', async () => {
		const { hostname, id } = await addDomain();
		await addLink(id, { paths: ['/menu'] });
		const settings = `/o/market/domains/${id}?/save`;
		const missing = { status: 404, headers: { 'x-robots-tag': 'noindex' } };

		const standard = await bub.open(hostname, '/nope');
		expect(standard).toMatchObject(missing);
		expect(standard.body).toContain('There is no link here.');

		await owner.submit(settings, { mode: 'html', html: '<h1>Lost at the market</h1>' });
		const custom = await bub.open(hostname, '/nope');
		expect(custom).toMatchObject(missing);
		expect(custom.body).toBe('<h1>Lost at the market</h1>');
		expect(await bub.open(hostname, '/%E0%A4%A')).toEqual(
			expect.objectContaining({ status: 404, body: custom.body })
		);

		await owner.submit(settings, { mode: 'cloak', url: 'https://example.com/?a="><script>&b=1' });
		const cloaked = await bub.open(hostname, '/nope');
		expect(cloaked).toMatchObject(missing);
		expect(cloaked.body).toContain('src="https://example.com/?a=%22%3E%3Cscript%3E&amp;b=1"');
	});

	test("doesn't reveal bub itself", async () => {
		const { hostname } = await addDomain();
		for (const host of [hostname, 'unknown.example']) {
			for (const target of ['/', '/login', '/o', '/api/auth/get-session']) {
				const reply = await bub.open(host, target);
				expect(reply.status, host + target).toBe(404);
				expect(reply.body).toContain('There is no link here.');
			}
		}
	});
});

test.each(['localhost', 'LOCALHOST', 'https://go.example', '192.0.2.1', 'taken.localhost'])(
	"%s can't be added as a domain",
	async (hostname) => {
		const other = await bub.signUp(`Other${++counter}`);
		const slug = await bub.createOrganization(other, `Other ${counter}`);
		await owner.submit('/o/market/domains', { hostname: 'taken.localhost' });

		expect(await other.submit(`/o/${slug}/domains`, { hostname })).toMatchObject({ status: 400 });
	}
);

describe('click statistics', () => {
	async function chartOf(target: string) {
		const { body } = await owner.get(target);
		const [, unit, first, last, highest] =
			/Clicks per (day|month) from ([^,"]*) to ([^,"]*), up to (\d+)/.exec(body) ?? [];
		const heights = [...body.matchAll(/style="height: ?([\d.]+)%/g)].map(([, height]) => +height);
		return { unit, first, last, highest: Number(highest), heights };
	}

	/** Moves a link into the past and gives it clicks from `daysAgo`. */
	function backdate(
		link: string,
		age: number,
		clicks: { daysAgo: number; path?: string; referrer?: string | null }[]
	) {
		const id = link.split('/').pop()!;
		const now = Date.now();
		bub.db.prepare('UPDATE link SET created_at = ? WHERE id = ?').run(now - age * DAY, id);
		bub.addClicks(
			id,
			clicks.map(({ daysAgo, ...click }) => ({ at: now - daysAgo * DAY, ...click }))
		);
	}

	test('count visits per path and site, but not previews by HEAD', async () => {
		const { hostname, id } = await addDomain();
		const link = await addLink(id, { paths: ['/menu', '/food', '/eat'] });

		await bub.open(hostname, '/menu', { referrer: 'https://www.example.org/some/page' });
		await bub.open(hostname, '/menu/', { referrer: 'https://example.org/' });
		await bub.open(hostname, '/food', { referrer: 'not a url' });
		await bub.open(hostname, '/food');
		await bub.open(hostname, '/food', { method: 'HEAD' });
		await bub.open(hostname, '/nope');

		expect(await rows(link)).toEqual([
			'Path: Clicks',
			'/menu: 2',
			'/food: 2',
			'/eat: 0',
			'Came from: Clicks',
			'Direct or unknown: 2',
			'example.org: 2'
		]);
		expect(await chartOf(link)).toMatchObject({
			unit: 'day',
			highest: 4,
			heights: [0, 0, 0, 0, 0, 0, 100]
		});
	});

	test('leave out bots, which are still redirected', async () => {
		const { hostname, id } = await addDomain();
		const link = await addLink(id, { paths: ['/menu'] });
		const bots = [
			null,
			'curl/8.19.0',
			'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
			'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
			'WhatsApp/2.24.6.77 A',
			'TelegramBot (like TwitterBot)',
			'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
			'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
		];
		for (const userAgent of bots) {
			const { status } = await bub.open(hostname, '/menu', { userAgent });
			expect(status, `redirecting ${userAgent}`).toBe(302);
		}
		await bub.open(hostname, '/menu');

		expect((await owner.get(link)).body).toContain('1 click<');
		expect((await chartOf(link)).highest).toBe(1);
		const { body } = await owner.get('/o/market');
		const listed = body.split('<li').find((item) => item.includes(link));
		expect(listed).toMatch(/>\s*1\s*<span class="sr-only">click<\/span>/);
		const kept = bub.db.prepare('SELECT count(*) FROM click WHERE link_id = ? AND bot = 1').pluck();
		expect(kept.get(link.split('/').pop())).toBe(bots.length);
	});

	test('include people in the browsers built into apps', async () => {
		const { hostname, id } = await addDomain();
		const link = await addLink(id, { paths: ['/menu'] });
		const apps = [
			'Mozilla/5.0 (Linux; Android 16; SM-A075M Build/BP4A.251205.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/159.0.8154.107 Mobile Safari/537.36 TwitterAndroid/12.52.0-prod.01 (312520001-r-01) SM-A075M/16 (samsung;SM-A075M;samsung;a07ub;0;;1;2015)',
			'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 370.0.0.26.81 (iPhone15,2; iOS 18_3; en_US; en; scale=3.00; 1179x2556; 698600513)',
			'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22D60 [FBAN/FBIOS;FBAV/500.0.0.50.107;FBBV/698600513;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/18.3;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5]'
		];
		for (const userAgent of apps) await bub.open(hostname, '/menu', { userAgent });

		expect((await owner.get(link)).body).toContain(`${apps.length} clicks<`);
	});

	test('count a page loaded in advance only once someone opens it', async () => {
		const { hostname, id } = await addDomain();
		const link = await addLink(id, { paths: ['/menu'] });

		for (const purpose of ['prefetch', 'prefetch;prerender']) {
			const guess = await bub.open(hostname, '/menu', { headers: { 'sec-purpose': purpose } });
			expect(guess.status).toBe(503);
			expect(guess.headers['cache-control']).toBe('no-store');
		}
		expect((await owner.get(link)).body).toContain('No clicks yet');

		await bub.open(hostname, '/menu');
		expect((await owner.get(link)).body).toContain('1 click<');
	});

	test('can be limited to a period', async () => {
		const link = await addLink((await addDomain()).id, { paths: ['/menu', '/food'] });
		backdate(link, 60, [
			{ daysAgo: 2, referrer: 'https://recent.example/' },
			{ daysAgo: 12, path: 'food' },
			{ daysAgo: 12, path: 'food' },
			{ daysAgo: 50, path: 'gone', referrer: 'https://old.example/' }
		]);

		expect(await rows(link)).toEqual(
			expect.arrayContaining(['/menu: 1', '/food: 2', '/gone (removed): 1', 'old.example: 1'])
		);

		const month = await rows(`${link}?days=30`);
		expect(month).toEqual(expect.arrayContaining(['/menu: 1', '/food: 2', 'recent.example: 1']));
		expect(month.join()).not.toMatch(/gone|old\.example/);

		expect(await rows(`${link}?days=7`)).toEqual([
			'Path: Clicks',
			'/menu: 1',
			'/food: 0',
			'Came from: Clicks',
			'recent.example: 1'
		]);
		expect(await rows(`${link}?days=nonsense`)).toEqual(await rows(link));
	});

	test('are grouped by month for older links', async () => {
		const link = await addLink((await addDomain()).id, { paths: ['/menu'] });
		backdate(link, 400, [{ daysAgo: 200 }, { daysAgo: 200 }, { daysAgo: 1 }]);
		const month = (daysAgo: number) =>
			new Date(Date.now() - daysAgo * DAY).toLocaleDateString('en', {
				timeZone: 'UTC',
				month: 'short',
				year: 'numeric'
			});

		const chart = await chartOf(link);
		expect(chart).toMatchObject({
			unit: 'month',
			first: month(400),
			last: month(0),
			highest: 2
		});
		expect(chart.heights.filter((height) => height > 0)).toEqual([100, 50]);
		// 400 days touch 14 or 15 months, depending on today's date.
		expect([14, 15]).toContain(chart.heights.length);
		const recent = await chartOf(`${link}?days=30`);
		expect(recent).toMatchObject({ unit: 'day', highest: 1 });
		expect(recent.heights).toHaveLength(30);
	});

	test('add up the sites beyond the top ten', async () => {
		const link = await addLink((await addDomain()).id, { paths: ['/menu'] });
		const sites = Array.from({ length: 12 }, (_, index) => ({
			daysAgo: 0,
			referrer: `https://site${index}.example/`
		}));
		backdate(link, 1, [...sites, ...sites.slice(0, 10)]);

		const listed = await rows(link);
		expect(listed.filter((row) => /^site\d+\.example: 2$/.test(row))).toHaveLength(10);
		expect(listed.at(-1)).toBe('Other sites: 2');
	});

	test('of an unvisited link are empty', async () => {
		const link = await addLink((await addDomain()).id, { paths: ['/menu'] });
		expect((await owner.get(link)).body).toContain('No clicks yet');
		expect((await owner.get(`${link}?days=7`)).body).toContain('No clicks in the last 7 days');
		expect(await rows(link)).toEqual([]);
		expect((await chartOf(link)).heights).toEqual([]);
	});
});

describe('site icons', () => {
	test('come from the service that an administrator chose', async () => {
		const root = await bub.signUp('Icons');
		bub.db.prepare('UPDATE user SET is_admin = 1 WHERE id = ?').run(bub.userId('Icons'));
		await root.submit('/new', { name: 'Icons' });
		const source = async () => /siteIcons:"(\w+)"/.exec((await root.get('/o/icons')).body)?.[1];
		const choose = async (source: string) =>
			(await root.submit('/admin?/icons', { source })).status;

		expect(await source()).toBe('duckduckgo');
		expect(await choose('google')).toBe(200);
		expect(await source()).toBe('google');
		expect(await choose('elsewhere')).toBe(400);
		expect(await source()).toBe('google');
		expect(await choose('none')).toBe(200);
		expect(await source()).toBe('none');
	});

	test('are only looked up for sites on the internet, by their domain alone', () => {
		const secret = 'https://user:pass@www.example.com:8443/private?key=1';
		expect(siteIconUrl(secret, 'duckduckgo')).toBe(
			'https://icons.duckduckgo.com/ip3/www.example.com.ico'
		);
		expect(siteIconUrl(secret, 'google')).toBe(
			'https://www.google.com/s2/favicons?sz=64&domain=www.example.com'
		);
		expect(siteIconUrl(secret, 'none')).toBeUndefined();
		const internal = ['nas', 'nas.local', 'nas.home.arpa', 'wiki.internal', 'wiki.corp'];
		for (const host of ['localhost', ...internal, '10.0.0.1', '[::1]'])
			expect(siteIconUrl(`http://${host}/`, 'duckduckgo'), host).toBeUndefined();
		expect(siteIconUrl('https://home.example/', 'duckduckgo')).toBeDefined();
	});
});
