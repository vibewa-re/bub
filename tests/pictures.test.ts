import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
	emailOf,
	PASSWORD,
	startInstance,
	type Instance,
	type Visitor
} from './support/instance.ts';

let bub: Instance;
let owner: Visitor;

/** Stands in for the site at https://pictures.test. */
let site: Server;
const requested: string[] = [];

beforeAll(async () => {
	site = createServer((request, response) => {
		requested.push(request.url!);
		const [status, headers, body] = answers[request.url!] ?? [404, {}, ''];
		response.writeHead(status, headers).end(Buffer.from(body, 'latin1'));
	}).listen(0, '127.0.0.1');
	await once(site, 'listening');
	bub = await startInstance({
		TEST_PICTURES: `http://127.0.0.1:${(site.address() as AddressInfo).port}`
	});
	await bub.setOutdated('pictures.test', '93.184.216.34');
	await bub.setOutdated('metadata.test', '169.254.169.254');
	await bub.setOutdated('mapped.test', '::ffff:127.0.0.1');
	await bub.pointHere('internal.test');
	owner = await bub.signUp('Owner');
});
afterAll(async () => {
	await bub.stop();
	site.close();
});

const PNG = '\x89PNG\r\n\x1a\n';

const redirect = (location: string) => [302, { location }, ''] as const;
const answers: Record<string, readonly [number, Record<string, string>, string]> = {
	'/me.png': [200, {}, `${PNG}remote`],
	'/kept.png': [200, {}, `${PNG}kept`],
	'/moved': redirect('/me.png'),
	'/loop': redirect('/loop'),
	'/inside': redirect('https://internal.test/secret.png'),
	'/unencrypted': redirect('http://pictures.test/me.png'),
	'/page': [200, { 'content-type': 'image/png' }, '<script>'],
	'/large': [200, {}, PNG + 'x'.repeat(1024 * 1024)],
	'/secret.png': [200, {}, `${PNG}secret`]
};

function upload(content: string, type = 'image/png') {
	const data = new FormData();
	data.set('file', new Blob([Buffer.from(content, 'latin1')], { type }), 'picture');
	data.set('url', '');
	return data;
}

const uploaded = (body: string) => /\/picture\/[\da-f-]{36}/.exec(body)?.[0];
const count = () => bub.db.prepare('SELECT count(*) FROM picture').pluck().get();

test('people can upload a picture, replace it with an address and remove it', async () => {
	const visitor = await bub.signUp('Pic');
	const save = (data: FormData | Record<string, string>) =>
		visitor.submit('/account?/picture', data);

	expect((await save(upload(`${PNG}first`))).status).toBe(200);
	const first = uploaded((await visitor.get('/o')).body)!;
	const reply = await owner.get(first);
	expect(reply.status).toBe(200);
	expect(reply.body).toContain('first');
	expect(await bub.visitor().get(first)).toMatchObject({ location: '/login' });

	// Browsers keep what they got for an address, so another picture needs another one.
	await save(upload(`${PNG}second`));
	const second = uploaded((await visitor.get('/o')).body)!;
	expect(second).not.toBe(first);
	expect((await owner.get(first)).status).toBe(404);

	expect((await save({ url: 'pictures.test/me.png' })).status).toBe(200);
	const page = (await visitor.get('/account')).body;
	// The address is only there to edit it. Browsers get the picture from bub.
	expect(page).toContain('value="https://pictures.test/me.png"');
	expect(page).not.toContain('src="https://pictures.test');
	expect((await owner.get(uploaded(page)!)).body).toContain('remote');
	expect((await owner.get(second)).status).toBe(404);

	expect((await visitor.submit('/account?/removePicture')).status).toBe(200);
	expect((await visitor.get('/account')).body).not.toMatch(/me\.png|\/picture\//);
	expect(count()).toBe(0);
});

test('files that are no pictures and other addresses are refused, and keep the old picture', async () => {
	const visitor = await bub.signUp('Ref');
	const save = (data: FormData | Record<string, string>) =>
		visitor.submit('/account?/picture', data);
	await save({ url: 'https://pictures.test/kept.png' });

	const refused: (FormData | Record<string, string>)[] = [
		upload('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>', 'image/svg+xml'),
		upload('<script>', 'image/png'),
		upload(PNG + 'x'.repeat(384 * 1024)),
		{},
		{ url: '  ' },
		{ url: 'http://example.com/a.png' },
		{ url: 'javascript:alert(1)' },
		{ url: 'data:image/png;base64,AAAA' },
		...['/missing', '/loop', '/inside', '/unencrypted', '/page', '/large'].map((path) => ({
			url: `https://pictures.test${path}`
		})),
		{ url: `https://example.com/${'a'.repeat(2048)}` }
	];
	for (const data of refused) expect((await save(data)).status).toBe(400);
	expect((await visitor.get('/account')).body).toContain('value="https://pictures.test/kept.png"');
	expect((await owner.get(uploaded((await visitor.get('/o')).body)!)).body).toContain('kept');
	await visitor.submit('/account?/removePicture');
});

test('only admins can set the icon of an organization, which its members see', async () => {
	const slug = await bub.createOrganization(owner, 'Iconic');
	const editor = await bub.signUp('Editor');
	const invitation = await bub.invite(owner, slug, emailOf('Editor'), 'editor');
	await editor.submit(`/invite/${invitation}`);
	const settings = `/o/${slug}/settings`;

	expect((await editor.submit(`${settings}?/picture`, upload(PNG))).status).toBe(403);
	expect((await owner.submit(`${settings}?/picture`, upload(PNG))).status).toBe(200);
	const icon = uploaded((await editor.get(`/o/${slug}`)).body)!;
	expect((await editor.get('/o')).body).toContain(icon);
	expect((await editor.get(icon)).status).toBe(200);

	expect((await editor.submit(`${settings}?/removePicture`)).status).toBe(403);
	expect((await owner.submit(`${settings}?/removePicture`)).status).toBe(200);
	expect((await editor.get('/o')).body).not.toContain('/picture/');
});

test("a deleted account's picture goes with it", async () => {
	const visitor = await bub.signUp('Gone');
	await visitor.submit('/account?/picture', upload(PNG));
	expect(count()).toBe(1);
	expect((await visitor.submit('/account?/delete', { password: PASSWORD })).status).toBe(303);
	expect(count()).toBe(0);
});

test('bub follows redirects, but only gets pictures from public addresses', async () => {
	const visitor = await bub.signUp('Curious');
	const save = (url: string) => visitor.submit('/account?/picture', { url });
	expect((await save('https://pictures.test/moved')).status).toBe(200);
	expect((await owner.get(uploaded((await visitor.get('/o')).body)!)).body).toContain('remote');

	requested.length = 0;
	const inside = [
		'internal.test',
		'metadata.test',
		'mapped.test',
		'pictures.test:8443',
		'127.0.0.1',
		'2130706433',
		'10.0.0.1',
		'172.16.0.1',
		'192.168.1.1',
		'100.64.0.1',
		'0.0.0.0',
		'[::1]',
		'[::ffff:127.0.0.1]',
		'[64:ff9b::7f00:1]',
		'[2002:7f00:1::]',
		'[fd00::1]',
		'[fe80::1]'
	];
	for (const host of inside) {
		const reply = await save(`https://${host}/secret.png`);
		expect(reply.status, host).toBe(400);
		expect(reply.body, host).toContain("couldn't get a picture from that address");
	}
	expect(requested).toEqual([]);
	await visitor.submit('/account?/removePicture');
});
