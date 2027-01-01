/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment,
   @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call,
   @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return
   -- The answers are JSON, and the tests say what shape they expect. */
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
	emailOf,
	PASSWORD,
	startInstance,
	type Instance,
	type Visitor
} from './support/instance.ts';

let bub: Instance;
let owner: Visitor;
let viewer: Visitor;
let domain: string;

const REDIRECT = 'http://127.0.0.1:7777/callback';

type Answer = { status: number; body: any; headers: Headers };

/** A program, which keeps no cookies. Each request comes from a new address unless it names one. */
async function send(path: string, init: RequestInit = {}): Promise<Answer> {
	const response = await fetch(bub.origin + path, {
		...init,
		headers: { 'x-test-address': `10.${[...randomBytes(3)].join('.')}`, ...init.headers }
	});
	const text = await response.text();
	let body: unknown = text;
	try {
		body = JSON.parse(text);
	} catch {
		// Not every answer is JSON.
	}
	return { status: response.status, body, headers: response.headers };
}

const form = (path: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
	send(path, { method: 'POST', headers, body: new URLSearchParams(fields) });

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
	send(path, {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...headers },
		body: JSON.stringify(body)
	});

/** Registers a program the way one that speaks MCP does, and returns its id. */
async function register(name = 'Assistant', more: Record<string, unknown> = {}) {
	const registered = await post('/oauth/register', {
		client_name: name,
		redirect_uris: [REDIRECT],
		...more
	});
	expect(registered.status).toBe(201);
	return registered.body as { client_id: string; client_secret?: string };
}

function pkce() {
	const verifier = randomBytes(32).toString('base64url');
	return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

const authorizePath = (clientId: string, challenge: string, more: Record<string, string> = {}) =>
	'/oauth/authorize?' +
	new URLSearchParams({
		response_type: 'code',
		client_id: clientId,
		redirect_uri: REDIRECT,
		code_challenge: challenge,
		code_challenge_method: 'S256',
		state: 'xyz',
		...more
	}).toString();

/** Has someone let a program into an organization, and returns the tokens it gets for that. */
async function connect(
	person: Visitor,
	organization: string,
	{ scope, client }: { scope?: string; client?: { client_id: string; client_secret?: string } } = {}
) {
	const { client_id, client_secret } = client ?? (await register());
	const { verifier, challenge } = pkce();
	const path = authorizePath(client_id, challenge, scope ? { scope } : {});
	const allowed = await person.submit(path, { decision: 'allow', organization });
	expect(allowed.status).toBe(303);
	const back = new URL(allowed.location!);
	expect(back.origin + back.pathname).toBe(REDIRECT);
	expect(back.searchParams.get('state')).toBe('xyz');
	expect(back.searchParams.get('iss')).toBe(bub.origin);

	const tokens = await form('/oauth/token', {
		grant_type: 'authorization_code',
		code: back.searchParams.get('code')!,
		redirect_uri: REDIRECT,
		code_verifier: verifier,
		client_id,
		...(client_secret && { client_secret })
	});
	expect(tokens.status).toBe(200);
	const {
		access_token,
		refresh_token,
		token_type,
		scope: given
	} = tokens.body as Record<string, string>;
	const code = back.searchParams.get('code')!;
	return { access_token, refresh_token, token_type, scope: given, client_id, code };
}

const api = (token: string, method: string, path: string, body?: unknown) =>
	send(`/api/v1${path}`, {
		method,
		headers: {
			authorization: `Bearer ${token}`,
			...(body !== undefined && { 'content-type': 'application/json' })
		},
		body: body === undefined ? undefined : JSON.stringify(body)
	});

let rpcId = 0;
const mcp = (token: string | null, method: string, params?: unknown) =>
	post(
		'/mcp',
		{ jsonrpc: '2.0', id: ++rpcId, method, ...(params !== undefined && { params }) },
		token ? { authorization: `Bearer ${token}` } : {}
	);

const call = async (token: string, name: string, args: Record<string, unknown> = {}) => {
	const { body } = await mcp(token, 'tools/call', { name, arguments: args });
	const [{ text }] = body.result.content;
	return { isError: body.result.isError as boolean, text: text as string };
};

async function join(name: string, role: string): Promise<Visitor> {
	const person = await bub.signUp(name);
	const invitation = await bub.invite(owner, 'market', emailOf(name), role);
	expect((await person.submit(`/invite/${invitation}`)).status).toBe(303);
	return person;
}

beforeAll(async () => {
	bub = await startInstance();
	owner = await bub.signUp('Owner');
	await bub.createOrganization(owner, 'Market');
	await bub.createOrganization(owner, 'Bakery');
	const added = await owner.submit('/o/market/domains', { hostname: 'go.localhost' });
	domain = added.location!.split('/').at(-1)!;
	viewer = await join('Viewer', 'viewer');
});
afterAll(() => bub.stop());

describe('the OAuth server', () => {
	test('says where everything is', async () => {
		const { status, body } = await send('/.well-known/oauth-authorization-server');
		expect(status).toBe(200);
		expect(body).toMatchObject({
			issuer: bub.origin,
			authorization_endpoint: `${bub.origin}/oauth/authorize`,
			token_endpoint: `${bub.origin}/oauth/token`,
			registration_endpoint: `${bub.origin}/oauth/register`,
			code_challenge_methods_supported: ['S256']
		});
		const resource = await send('/.well-known/oauth-protected-resource/mcp');
		expect(resource.body).toMatchObject({
			resource: `${bub.origin}/mcp`,
			authorization_servers: [bub.origin]
		});
		expect((await send('/.well-known/oauth-protected-resource/elsewhere')).status).toBe(404);
	});

	test('only registers programs with addresses that are safe to send people to', async () => {
		for (const redirect_uris of [
			undefined,
			[],
			['http://example.com/callback'],
			['javascript:alert(1)'],
			['https://example.com/#fragment']
		]) {
			const refused = await post('/oauth/register', { client_name: 'Bad', redirect_uris });
			expect(refused.status, JSON.stringify(redirect_uris)).toBe(400);
		}
		const { client_id, client_secret } = await register('Desktop');
		expect(client_id).toBeTruthy();
		expect(client_secret).toBeUndefined();
	});

	test("doesn't let one address register programs without end", async () => {
		const from = { 'x-test-address': '10.9.9.9' };
		const metadata = { client_name: 'Flood', redirect_uris: [REDIRECT] };
		for (let count = 0; count < 20; count++) {
			expect((await post('/oauth/register', metadata, from)).status).toBe(201);
		}
		expect((await post('/oauth/register', metadata, from)).status).toBe(429);
		expect((await post('/oauth/register', metadata)).status).toBe(201);
	});

	test('asks people to log in first, and brings them back', async () => {
		const { client_id } = await register();
		const path = authorizePath(client_id, pkce().challenge);
		const stranger = bub.visitor();
		const asked = await stranger.get(path);
		expect(asked.status).toBe(303);
		expect(asked.location).toBe(`/login?next=${encodeURIComponent(path)}`);

		const login = await stranger.submit(asked.location!, {
			email: emailOf('Owner'),
			password: PASSWORD
		});
		expect(login.location).toBe(path);
		const page = await stranger.get(path);
		expect(page.status).toBe(200);
		expect(page.body).toContain('Assistant');
		expect(page.body).toContain('registered itself');

		// Nothing but that page is somewhere to go on to.
		const elsewhere = await bub.visitor().submit('/login?next=//evil.example/', {
			email: emailOf('Owner'),
			password: PASSWORD
		});
		expect(elsewhere.location).toBe('/o');
	});

	test("doesn't send people where the program isn't set up for", async () => {
		const { client_id } = await register();
		const { challenge } = pkce();
		const wrong = authorizePath(client_id, challenge, {
			redirect_uri: 'https://evil.example/callback'
		});
		expect((await owner.get(wrong)).status).toBe(400);
		expect((await owner.submit(wrong, { decision: 'allow', organization: 'market' })).status).toBe(
			400
		);
		expect((await owner.get(authorizePath('nobody', challenge))).status).toBe(400);

		// Programs on the same machine listen on whatever port is free.
		const port = authorizePath(client_id, challenge, {
			redirect_uri: 'http://127.0.0.1:50123/callback'
		});
		expect((await owner.get(port)).status).toBe(200);

		// A request that is wrong stays here. Anyone can register a program, and sending people on
		// to it without their doing anything would make bub a way to get them anywhere.
		const mistakes: Record<string, string>[] = [
			{ code_challenge: '', code_challenge_method: 'plain' },
			{ response_type: 'token' },
			{ resource: 'https://elsewhere.example/mcp' },
			{ scope: 'everything' }
		];
		for (const wrongly of mistakes) {
			const stays = await owner.get(authorizePath(client_id, challenge, wrongly));
			expect(stays.status, JSON.stringify(wrongly)).toBe(400);
			expect(stays.location).toBeNull();
		}
		// Scopes that bub doesn't know are left out, as long as it knows one of them.
		expect(
			(await owner.get(authorizePath(client_id, challenge, { scope: 'x links:read' }))).status
		).toBe(200);
	});

	test('says where people end up, and vouches for no app of strangers', async () => {
		const { client_id } = await register('Claude');
		const page = await owner.get(authorizePath(client_id, pkce().challenge));
		expect(page.body).toContain('registered itself');
		expect(page.body).toContain('127.0.0.1:7777');

		// Anyone can start an organization and give it and its app a name that people trust.
		const stranger = await bub.signUp('Stranger');
		await bub.createOrganization(stranger, 'Trusted');
		await stranger.submit('/o/trusted/settings/oauth-apps?/create', {
			name: 'Helper',
			redirectUris: REDIRECT,
			kind: 'public'
		});
		const { id } = bub.db
			.prepare<[], { id: string }>("SELECT id FROM oauth_client WHERE name = 'Helper'")
			.get()!;
		const theirs = await owner.get(authorizePath(id, pkce().challenge));
		expect(theirs.body).not.toContain('It is an app of');
		expect(theirs.body).toContain("aren't a member of");
		expect(theirs.body).toContain('127.0.0.1:7777');
		expect((await stranger.get(authorizePath(id, pkce().challenge))).body).toContain(
			'It is an app of Trusted'
		);
	});

	test('tells the program when someone says no', async () => {
		const { client_id } = await register();
		const denied = await owner.submit(authorizePath(client_id, pkce().challenge), {
			decision: 'deny',
			organization: 'market'
		});
		const back = new URL(denied.location!);
		expect(back.searchParams.get('error')).toBe('access_denied');
		expect(back.searchParams.get('state')).toBe('xyz');
		expect(bub.db.prepare('SELECT * FROM oauth_grant WHERE client_id = ?').all(client_id)).toEqual(
			[]
		);
	});

	test("only lets people into organizations they're a member of", async () => {
		const { client_id } = await register();
		const refused = await viewer.submit(authorizePath(client_id, pkce().challenge), {
			decision: 'allow',
			organization: 'bakery'
		});
		expect(refused.status).toBe(400);
	});

	test('gives tokens for a code once, and only with the verifier', async () => {
		const client = await register();
		const { verifier, challenge } = pkce();
		const allowed = await owner.submit(authorizePath(client.client_id, challenge), {
			decision: 'allow',
			organization: 'market'
		});
		const code = new URL(allowed.location!).searchParams.get('code')!;
		const exchange = (code_verifier: string, client_id = client.client_id) =>
			form('/oauth/token', { grant_type: 'authorization_code', code, code_verifier, client_id });

		const guessed = await exchange(pkce().verifier);
		expect(guessed.status).toBe(400);
		expect(guessed.body.error).toBe('invalid_grant');
		// A wrong try used the code up.
		expect((await exchange(verifier)).status).toBe(400);

		const tokens = await connect(owner, 'market', { client });
		expect(tokens.token_type).toBe('Bearer');
		const again = await form('/oauth/token', {
			grant_type: 'authorization_code',
			code: tokens.code,
			code_verifier: verifier,
			client_id: client.client_id
		});
		expect(again.status).toBe(400);
		// Someone else saw the code, so what it gave out the first time ends as well.
		expect((await api(tokens.access_token, 'GET', '/organization')).status).toBe(401);
		expect((await exchange(verifier, 'nobody')).status).toBe(401);

		const stored = JSON.stringify(bub.db.prepare('SELECT * FROM oauth_token').all());
		expect(stored).not.toContain(tokens.access_token);
		expect(stored).not.toContain(tokens.refresh_token);
	});

	test('replaces tokens, and stops when an old refresh token comes back', async () => {
		const tokens = await connect(owner, 'market');
		const refresh = (refresh_token: string) =>
			form('/oauth/token', {
				grant_type: 'refresh_token',
				refresh_token,
				client_id: tokens.client_id
			});

		const renewed = await refresh(tokens.refresh_token);
		expect(renewed.status).toBe(200);
		expect(renewed.body.access_token).not.toBe(tokens.access_token);
		expect((await api(tokens.access_token, 'GET', '/organization')).status).toBe(401);
		expect((await api(renewed.body.access_token, 'GET', '/organization')).status).toBe(200);

		// A program that asks twice at once, or again because the answer got lost, is refused
		// without losing what the first request got.
		expect((await refresh(tokens.refresh_token)).status).toBe(400);
		expect((await api(renewed.body.access_token, 'GET', '/organization')).status).toBe(200);

		// Later, someone has the old one. Nobody can tell who, so what came of it ends too.
		bub.db.prepare('UPDATE oauth_spent_token SET spent_at = 0').run();
		expect((await refresh(tokens.refresh_token)).status).toBe(400);
		expect((await api(renewed.body.access_token, 'GET', '/organization')).status).toBe(401);
		expect((await refresh(renewed.body.refresh_token)).status).toBe(400);
	});

	test('stops for a refresh token from any time before, not only the last', async () => {
		const tokens = await connect(owner, 'market');
		const refresh = (refresh_token: string) =>
			form('/oauth/token', {
				grant_type: 'refresh_token',
				refresh_token,
				client_id: tokens.client_id
			});

		// A thief is two tokens ahead when the program comes with the one it has.
		const once = await refresh(tokens.refresh_token);
		const twice = await refresh(once.body.refresh_token);
		expect(twice.status).toBe(200);
		bub.db.prepare('UPDATE oauth_spent_token SET spent_at = 0').run();
		expect((await refresh(tokens.refresh_token)).status).toBe(400);
		expect((await api(twice.body.access_token, 'GET', '/organization')).status).toBe(401);
		expect((await refresh(twice.body.refresh_token)).status).toBe(400);
		expect(bub.db.prepare('SELECT count(*) AS left FROM oauth_spent_token').get()).toEqual({
			left: 0
		});
	});

	test('lets a program give its tokens back', async () => {
		const tokens = await connect(owner, 'market');
		const revoked = await form('/oauth/revoke', {
			token: tokens.refresh_token,
			client_id: tokens.client_id
		});
		expect(revoked.status).toBe(200);
		expect((await api(tokens.access_token, 'GET', '/organization')).status).toBe(401);
	});
});

describe('an app of an organization', () => {
	test('is registered by an admin and proves itself with its secret', async () => {
		expect((await viewer.get('/o/market/settings/oauth-apps')).status).toBe(403);
		const refused = await owner.submit('/o/market/settings/oauth-apps?/create', {
			name: 'Dashboard',
			redirectUris: 'http://example.com/callback',
			kind: 'confidential'
		});
		expect(refused.status).toBe(400);

		const created = await owner.submit('/o/market/settings/oauth-apps?/create', {
			name: 'Dashboard',
			redirectUris: `${REDIRECT}\nhttps://example.com/callback`,
			kind: 'confidential'
		});
		expect(created.status).toBe(200);
		const [client_secret] = /bubcs_[\w-]{43}/.exec(created.body)!;
		const { id: client_id } = bub.db
			.prepare<[], { id: string }>("SELECT id FROM oauth_client WHERE name = 'Dashboard'")
			.get()!;
		expect(JSON.stringify(bub.db.prepare('SELECT * FROM oauth_client').all())).not.toContain(
			client_secret
		);
		expect((await owner.get('/o/market/settings/oauth-apps')).body).not.toContain(client_secret);

		const { verifier, challenge } = pkce();
		const page = await owner.get(authorizePath(client_id, challenge));
		expect(page.body).toContain('It is an app of Market');
		expect(page.body).not.toContain('registered itself');
		const allowed = await owner.submit(authorizePath(client_id, challenge), {
			decision: 'allow',
			organization: 'bakery'
		});
		const fields = {
			grant_type: 'authorization_code',
			code: new URL(allowed.location!).searchParams.get('code')!,
			code_verifier: verifier
		};
		expect((await form('/oauth/token', { ...fields, client_id })).status).toBe(401);
		const basic = Buffer.from(`${client_id}:${client_secret}`).toString('base64');
		const tokens = await form('/oauth/token', fields, { authorization: `Basic ${basic}` });
		expect(tokens.status).toBe(200);
		// The app is Market's, but people let it into any organization of theirs.
		expect((await api(tokens.body.access_token, 'GET', '/organization')).body.slug).toBe('bakery');

		const id = client_id;
		expect((await owner.submit('/o/bakery/settings/oauth-apps?/delete', { id })).status).toBe(200);
		expect((await api(tokens.body.access_token, 'GET', '/organization')).status).toBe(200);
		await owner.submit('/o/market/settings/oauth-apps?/delete', { id });
		expect((await api(tokens.body.access_token, 'GET', '/organization')).status).toBe(401);
	});
});

describe('an access token', () => {
	test('does what it was given, in the name of the member', async () => {
		const tokens = await connect(owner, 'market', { scope: 'links:write folders:read' });
		// Writing comes with reading.
		expect(tokens.scope).toBe('links:read links:write folders:read');
		const made = await api(tokens.access_token, 'POST', '/links', {
			domainId: domain,
			destination: 'https://example.com/'
		});
		expect(made.status).toBe(201);
		expect(bub.db.prepare('SELECT created_by FROM link WHERE id = ?').get(made.body.id)).toEqual({
			created_by: bub.userId('Owner')
		});
		expect((await api(tokens.access_token, 'GET', '/folders')).status).toBe(200);
		expect((await api(tokens.access_token, 'POST', '/folders', { name: 'No' })).status).toBe(403);
		expect((await api(tokens.access_token, 'GET', '/domains')).status).toBe(403);
	});

	test("never does more than the member's role, and nothing once they left", async () => {
		const person = await join('Mover', 'viewer');
		const { access_token } = await connect(person, 'market');
		const link = { domainId: domain, destination: 'https://example.com/' };
		expect((await api(access_token, 'GET', '/links')).status).toBe(200);
		expect((await api(access_token, 'POST', '/links', link)).status).toBe(403);

		const { id: member } = bub.db
			.prepare<[string], { id: string }>('SELECT id FROM member WHERE user_id = ?')
			.get(bub.userId('Mover'))!;
		// What they agreed to is what a viewer can do. A higher role later doesn't add to it.
		await owner.submit('/o/market/settings/members?/role', { member, role: 'editor' });
		expect((await api(access_token, 'POST', '/links', link)).status).toBe(403);
		// Asked again, it is what an editor can do, and less once they are a viewer again.
		const asEditor = await connect(person, 'market');
		expect((await api(asEditor.access_token, 'POST', '/links', link)).status).toBe(201);
		expect(
			(await api(asEditor.access_token, 'POST', '/domains', { hostname: 'no.localhost' })).status
		).toBe(403);
		await owner.submit('/o/market/settings/members?/role', { member, role: 'viewer' });
		expect((await api(asEditor.access_token, 'POST', '/links', link)).status).toBe(403);

		await owner.submit('/o/market/settings/members?/remove', { member });
		expect((await api(access_token, 'GET', '/links')).status).toBe(401);
		// And it doesn't come back if they do.
		expect(
			bub.db
				.prepare('SELECT count(*) AS left FROM oauth_grant WHERE user_id = ?')
				.get(bub.userId('Mover'))
		).toEqual({ left: 0 });
	});

	test('ends for good when the member leaves, whichever way, and joins again', async () => {
		const person = await join('Leaver', 'editor');
		const tokens = await connect(person, 'market');
		const { id: organizationId } = bub.db
			.prepare<[], { id: string }>("SELECT id FROM organization WHERE slug = 'market'")
			.get()!;
		// Not through a page of bub, which could clean up after it.
		expect((await person.api('/organization/leave', { organizationId })).status).toBe(200);
		expect((await api(tokens.access_token, 'GET', '/links')).status).toBe(401);

		const invitation = await bub.invite(owner, 'market', emailOf('Leaver'), 'admin');
		expect((await person.submit(`/invite/${invitation}`)).status).toBe(303);
		expect((await api(tokens.access_token, 'GET', '/links')).status).toBe(401);
		const refreshed = await form('/oauth/token', {
			grant_type: 'refresh_token',
			refresh_token: tokens.refresh_token,
			client_id: tokens.client_id
		});
		expect(refreshed.status).toBe(400);
	});

	test('is listed with all it can do, and only while it can do anything', async () => {
		const person = await join('Lessener', 'editor');
		const client = await register('Shrinking');
		const wide = await connect(person, 'market', { client });
		await connect(person, 'market', { client, scope: 'links:read' });
		// The first tokens still write, so the list must not say that the app only reads.
		const listed = async () => (await person.get('/account')).body.split('Connected apps')[1] ?? '';
		expect(await listed()).toContain('Folders: read and write');

		for (const row of bub.db
			.prepare<[string], { id: string }>(
				'SELECT oauth_token.id FROM oauth_token JOIN oauth_grant ON oauth_grant.id = grant_id WHERE client_id = ?'
			)
			.all(client.client_id)) {
			bub.db.prepare('DELETE FROM oauth_token WHERE id = ?').run(row.id);
		}
		expect((await api(wide.access_token, 'GET', '/links')).status).toBe(401);
		expect(await listed()).not.toContain('Shrinking');
	});

	test('keeps what it was given when the same program is let in again', async () => {
		const client = await register('Twice');
		const narrow = await connect(owner, 'market', { client, scope: 'links:read' });
		const wide = await connect(owner, 'market', { client });
		expect((await api(wide.access_token, 'GET', '/folders')).status).toBe(200);
		expect((await api(narrow.access_token, 'GET', '/links')).status).toBe(200);
		expect((await api(narrow.access_token, 'GET', '/folders')).status).toBe(403);
	});

	test('can be taken back by an admin and by who gave it', async () => {
		const first = await connect(viewer, 'market');
		const page = await owner.get('/o/market/settings/oauth-apps');
		expect(page.body).toContain('Viewer');
		const grantOf = (clientId: string) =>
			bub.db
				.prepare<[string], { id: string }>('SELECT id FROM oauth_grant WHERE client_id = ?')
				.get(clientId)!.id;

		// Not by an admin of another organization.
		const other = await bub.signUp('Other');
		await bub.createOrganization(other, 'Elsewhere');
		await other.submit('/o/elsewhere/settings/oauth-apps?/revoke', {
			id: grantOf(first.client_id)
		});
		await other.submit('/account?/disconnectApp', { id: grantOf(first.client_id) });
		expect((await api(first.access_token, 'GET', '/organization')).status).toBe(200);

		await owner.submit('/o/market/settings/oauth-apps?/revoke', { id: grantOf(first.client_id) });
		expect((await api(first.access_token, 'GET', '/organization')).status).toBe(401);

		const second = await connect(viewer, 'market');
		expect((await viewer.get('/account')).body).toContain('Connected apps');
		await viewer.submit('/account?/disconnectApp', { id: grantOf(second.client_id) });
		expect((await api(second.access_token, 'GET', '/organization')).status).toBe(401);
	});
});

describe('the MCP server', () => {
	test('tells programs without a token where people log in', async () => {
		for (const token of [null, 'bubat_' + 'x'.repeat(43), 'nonsense']) {
			const refused = await mcp(token, 'tools/list');
			expect(refused.status).toBe(401);
			expect(refused.headers.get('www-authenticate')).toContain(
				`resource_metadata="${bub.origin}/.well-known/oauth-protected-resource/mcp"`
			);
		}
		expect((await owner.submit('/mcp', {})).status).toBe(401);
		expect((await send('/mcp')).status).toBe(405);
	});

	test('speaks the protocol', async () => {
		const { access_token } = await connect(owner, 'market');
		const hello = await mcp(access_token, 'initialize', {
			protocolVersion: '2025-06-18',
			capabilities: {},
			clientInfo: { name: 'test', version: '1' }
		});
		expect(hello.status).toBe(200);
		expect(hello.body.result).toMatchObject({
			protocolVersion: '2025-06-18',
			capabilities: { tools: {} },
			serverInfo: { name: 'bub' }
		});
		expect(hello.body.result.instructions).toContain('Market');
		const newer = await mcp(access_token, 'initialize', { protocolVersion: '2099-01-01' });
		expect(newer.body.result.protocolVersion).toBe('2025-11-25');

		const notified = await post(
			'/mcp',
			{ jsonrpc: '2.0', method: 'notifications/initialized' },
			{ authorization: `Bearer ${access_token}` }
		);
		expect(notified.status).toBe(202);
		expect((await mcp(access_token, 'ping')).body.result).toEqual({});
		expect((await mcp(access_token, 'resources/list')).body.error.code).toBe(-32601);
		expect((await mcp(access_token, 'tools/call', { name: 'nothing' })).body.error.code).toBe(
			-32602
		);
	});

	test('offers the operations of the API as tools', async () => {
		const { access_token } = await connect(owner, 'market');
		const { body } = await mcp(access_token, 'tools/list');
		const tools = body.result.tools as { name: string; inputSchema: any; annotations: any }[];
		const names = tools.map(({ name }) => name);
		expect(names).toContain('create_link');
		expect(names).toContain('get_analytics');
		// What an agent reads before it writes a receiver for webhooks.
		const guide = await call(access_token, 'get_guide', {});
		expect(names).toContain('get_guide');
		expect(JSON.parse(guide.text).guides[0].url).toMatch(/\/docs\/webhooks\.md$/);
		expect(new Set(names).size).toBe(names.length);
		for (const { name, inputSchema } of tools) {
			expect(inputSchema.type, name).toBe('object');
			expect(JSON.stringify(inputSchema), name).not.toContain('$ref');
		}
		const update = tools.find(({ name }) => name === 'update_link')!;
		expect(update.inputSchema.required).toEqual(['linkId']);
		expect(update.inputSchema.properties).toHaveProperty('destination');
		expect(tools.find(({ name }) => name === 'delete_link')!.annotations.destructiveHint).toBe(
			true
		);

		const created = await call(access_token, 'create_link', {
			domainId: domain,
			destination: 'https://example.com/menu',
			path: 'mcp-menu'
		});
		expect(created.isError).toBe(false);
		const link = JSON.parse(created.text);
		expect(link.url).toMatch(/^http:\/\/go\.localhost:\d+\/mcp-menu$/);

		const changed = await call(access_token, 'update_link', { linkId: link.id, archived: true });
		expect(JSON.parse(changed.text).state).toBe('archived');
		const listed = await call(access_token, 'list_links', { search: 'mcp-menu', limit: 5 });
		expect(JSON.parse(listed.text).data.map(({ id }: any) => id)).toEqual([link.id]);
		expect((await call(access_token, 'get_analytics', { linkId: link.id })).isError).toBe(false);
		const today = new Date().toISOString().slice(0, 10);
		const days = { from: today, to: today };
		const counted = await call(access_token, 'get_analytics', days);
		expect(JSON.parse(counted.text)).toMatchObject({ period: 'custom', ...days });
		expect((await call(access_token, 'get_analytics', { from: today })).isError).toBe(true);

		// What is wrong goes to the model, which can do something about it.
		const taken = await call(access_token, 'create_link', {
			domainId: domain,
			destination: 'https://example.com/',
			path: 'mcp-menu'
		});
		expect(taken.isError).toBe(true);
		const typo = await call(access_token, 'update_link', { linkId: link.id, archive: true });
		expect(typo.isError).toBe(true);
		expect((await call(access_token, 'get_link', { linkId: 'nothing' })).isError).toBe(true);

		expect((await call(access_token, 'delete_link', { linkId: link.id })).text).toBe('Done.');
		expect((await call(access_token, 'get_link', { linkId: link.id })).isError).toBe(true);
	});

	test('only offers what the access reaches', async () => {
		const { access_token } = await connect(viewer, 'market');
		const { body } = await mcp(access_token, 'tools/list');
		const names = body.result.tools.map(({ name }: any) => name);
		expect(names).toContain('list_links');
		expect(names).not.toContain('create_link');
		const refused = await call(access_token, 'create_link', {
			domainId: domain,
			destination: 'https://example.com/'
		});
		expect(refused.isError).toBe(true);
		expect(refused.text).toContain('links:write');
	});

	test('takes an API key too', async () => {
		const created = await owner.submit('/o/market/settings/api-keys?/create', {
			name: 'Assistant',
			permissions: 'full'
		});
		const [key] = /bub_[\w-]{32}/.exec(created.body)!;
		const organization = await call(key, 'get_organization');
		expect(JSON.parse(organization.text).slug).toBe('market');
	});

	test('has a page that says how to connect', async () => {
		const page = await viewer.get('/o/market/settings/mcp');
		expect(page.status).toBe(200);
		expect(page.body).toContain(`${bub.origin}/mcp`);
		expect(page.body).toContain('create_link');
	});

	test('lists the clients that are connected, to admins those of everyone', async () => {
		const other = await join('Lister', 'viewer');
		const client = await register('Only of Lister');
		const { access_token } = await connect(other, 'market', { client });
		const pageOf = async (person: Visitor) =>
			(await person.get('/o/market/settings/mcp')).body.split('Connected clients')[1];

		expect(await pageOf(other)).toContain('Never used');
		expect(await pageOf(owner)).toContain('Only of Lister');
		expect(await pageOf(viewer)).not.toContain('Only of Lister');

		await call(access_token, 'get_organization');
		expect(await pageOf(other)).toContain('Last used on');
	});
});
