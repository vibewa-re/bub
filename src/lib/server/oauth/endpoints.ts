/**
 * What programs ask the OAuth server without anyone looking: what it can do, to be registered,
 * and for tokens. None of it goes by cookies, so any website may ask.
 */
import { isIPv6 } from 'node:net';
import { ORIGIN } from '$app/env/private';
import type { RequestEvent } from '@sveltejs/kit';
import { API_BASE, MCP_PATH, scopes } from '#lib/api/keys.ts';
import { MAX_APP_NAME_LENGTH, OAUTH_PATHS } from '#lib/oauth.ts';
import { cors } from '#lib/server/mcp.ts';
import { authenticateClient, createClient, forgetUnusedClients } from './clients.ts';
import { OAuthError, redeemCode, refreshTokens, revokeToken } from './grants.ts';

const AUTH_METHODS = ['none', 'client_secret_basic', 'client_secret_post'];

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), {
		status,
		headers: {
			'content-type': 'application/json',
			'cache-control': 'no-store',
			...cors,
			...headers
		}
	});

export const preflight = () => new Response(null, { status: 204, headers: cors });

const refuse = ({ code, message, status }: OAuthError) =>
	json(
		{ error: code, error_description: message },
		status,
		status === 401 ? { 'www-authenticate': 'Basic realm="bub"' } : {}
	);

/** Runs an endpoint and says what went wrong the way OAuth has it. */
async function answering(run: () => Response | Promise<Response>): Promise<Response> {
	try {
		return await run();
	} catch (cause) {
		if (cause instanceof OAuthError) return refuse(cause);
		console.error('A request to the OAuth server failed.', cause);
		return refuse(new OAuthError('server_error', 'Something went wrong on the server.', 500));
	}
}

/** RFC 8414: where everything is and what it takes. */
const serverMetadata = () => ({
	issuer: ORIGIN,
	authorization_endpoint: ORIGIN + OAUTH_PATHS.authorize,
	token_endpoint: ORIGIN + OAUTH_PATHS.token,
	registration_endpoint: ORIGIN + OAUTH_PATHS.register,
	revocation_endpoint: ORIGIN + OAUTH_PATHS.revoke,
	scopes_supported: scopes,
	response_types_supported: ['code'],
	response_modes_supported: ['query'],
	grant_types_supported: ['authorization_code', 'refresh_token'],
	token_endpoint_auth_methods_supported: AUTH_METHODS,
	revocation_endpoint_auth_methods_supported: AUTH_METHODS,
	code_challenge_methods_supported: ['S256'],
	authorization_response_iss_parameter_supported: true
});

/** RFC 9728: that the tokens for the API and for MCP come from this server. */
const resourceMetadata = (path: string) => ({
	resource: ORIGIN + path,
	resource_name: 'bub',
	authorization_servers: [ORIGIN],
	scopes_supported: scopes,
	bearer_methods_supported: ['header']
});

/**
 * Answers the well-known addresses where programs learn how to log people in, or returns null
 * for any other address. What is protected comes after the well-known part, as RFC 9728 has it.
 */
export function serveMetadata({ method, url }: Request): Response | null {
	const { pathname } = new URL(url);
	const resource = [MCP_PATH, API_BASE].find((path) => pathname === OAUTH_PATHS.resource + path);
	if (pathname !== OAUTH_PATHS.metadata && !resource) return null;
	if (method === 'OPTIONS') return preflight();
	if (method !== 'GET') return new Response(null, { status: 405, headers: { allow: 'GET' } });
	return json(resource ? resourceMetadata(resource) : serverMetadata(), 200, {
		'cache-control': 'public, max-age=3600'
	});
}

/** The form that a program sent, which is how OAuth wants to be asked. */
async function readForm(request: Request): Promise<URLSearchParams> {
	const type = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
	if (type !== 'application/x-www-form-urlencoded') {
		throw new OAuthError('invalid_request', 'Send the request as a form.');
	}
	return new URLSearchParams(await request.text());
}

function requireClient(request: Request, form: URLSearchParams) {
	const client = authenticateClient(request.headers, form);
	if (!client) throw new OAuthError('invalid_client', 'Unknown app or wrong secret.', 401);
	return client;
}

export const serveToken = ({ request }: RequestEvent) =>
	answering(async () => {
		const form = await readForm(request);
		const client = requireClient(request, form);
		switch (form.get('grant_type')) {
			case 'authorization_code':
				return json(redeemCode(client, form), 200, { pragma: 'no-cache' });
			case 'refresh_token':
				return json(refreshTokens(client, form), 200, { pragma: 'no-cache' });
			default:
				throw new OAuthError(
					'unsupported_grant_type',
					'Use `authorization_code` or `refresh_token`.'
				);
		}
	});

/** RFC 7009. Says nothing about whether there was such a token. */
export const serveRevocation = ({ request }: RequestEvent) =>
	answering(async () => {
		const form = await readForm(request);
		revokeToken(requireClient(request, form), form.get('token') ?? '');
		return json({});
	});

/** How many programs one address may register in an hour, since nobody has to log in for it. */
const REGISTRATIONS_PER_HOUR = 20;
const registrations = new Map<string, { count: number; until: number }>();

/** Whose registrations count together: one address, or a whole network of IPv6, which is one home. */
function sender(address: string): string {
	if (!isIPv6(address) || address.includes('.')) return address;
	const [head, tail = ''] = address.split('::');
	const start = head ? head.split(':') : [];
	const end = tail ? tail.split(':') : [];
	const groups = [...start, ...Array<string>(8 - start.length - end.length).fill('0'), ...end];
	return groups.slice(0, 4).join(':');
}

function isTooMany(from: string): boolean {
	const address = sender(from);
	const now = Date.now();
	for (const [key, { until }] of registrations) if (until < now) registrations.delete(key);
	const entry = registrations.get(address) ?? { count: 0, until: now + 60 * 60 * 1000 };
	registrations.set(address, { ...entry, count: entry.count + 1 });
	return entry.count >= REGISTRATIONS_PER_HOUR;
}

/**
 * RFC 7591: lets a program register itself, which programs that speak MCP count on. That gives
 * it nothing yet. It only gets somewhere once a person lets it in, and the page that asks them
 * says that the program is nobody's.
 */
export const serveRegistration = (event: RequestEvent) =>
	answering(async () => {
		if (isTooMany(event.getClientAddress())) {
			throw new OAuthError(
				'too_many_requests',
				'Too many apps from this address. Wait an hour.',
				429
			);
		}
		const invalid = (message: string) => new OAuthError('invalid_client_metadata', message);
		const metadata = (await event.request.json().catch(() => null)) as Record<
			string,
			unknown
		> | null;
		if (typeof metadata !== 'object' || metadata === null)
			throw invalid('Send the metadata as JSON.');

		const { redirect_uris: uris, client_name: name } = metadata;
		const method = metadata.token_endpoint_auth_method ?? 'none';
		if (!Array.isArray(uris) || !uris.every((uri) => typeof uri === 'string')) {
			throw new OAuthError('invalid_redirect_uri', 'Send `redirect_uris` as a list of addresses.');
		}
		if (typeof method !== 'string' || !AUTH_METHODS.includes(method)) {
			throw invalid(`Use one of ${AUTH_METHODS.join(', ')} as \`token_endpoint_auth_method\`.`);
		}
		const grants = metadata.grant_types;
		if (Array.isArray(grants) && !grants.includes('authorization_code')) {
			throw invalid('Only the `authorization_code` grant is offered.');
		}

		forgetUnusedClients();
		const redirectUris: string[] = uris;
		const clientName =
			(typeof name === 'string' && name.trim().slice(0, MAX_APP_NAME_LENGTH)) || 'Unnamed app';
		const created = createClient(null, {
			name: clientName,
			redirectUris,
			confidential: method !== 'none'
		});
		if ('message' in created) throw new OAuthError('invalid_redirect_uri', created.message);

		return json(
			{
				client_id: created.id,
				...(created.secret && { client_secret: created.secret, client_secret_expires_at: 0 }),
				client_id_issued_at: Math.floor(Date.now() / 1000),
				client_name: clientName,
				redirect_uris: redirectUris,
				token_endpoint_auth_method: method,
				grant_types: ['authorization_code', 'refresh_token'],
				response_types: ['code']
			},
			201
		);
	});
