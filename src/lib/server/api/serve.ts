/**
 * Answers the requests to the API. Who asks is decided by the key or token alone, never by
 * cookies, so no website can use the API with the session of someone who visits it.
 */
import { ORIGIN } from '$app/env/private';
import { isHttpError, type RequestEvent } from '@sveltejs/kit';
import { API_BASE } from '#lib/api/keys.ts';
import { openApiDocument } from '#lib/api/openapi.ts';
import { operations, type Operation, type OperationId } from '#lib/api/operations.ts';
import { ApiError } from './errors.ts';
import { findHolder } from './holder.ts';
import { perform } from './perform.ts';

/** Where the description of the API is, which takes no key. */
const DOCUMENT_PATH = '/openapi.json';

const routes = Object.entries<Operation>(operations).map(([id, operation]) => {
	const names: string[] = [];
	const pattern = operation.path.replace(/\{(\w+)\}/g, (_, name: string) => {
		names.push(name);
		return '([^/]+)';
	});
	return { id: id as OperationId, operation, names, pattern: new RegExp(`^${pattern}$`) };
});

let document: string | undefined;

export async function serveApi(event: RequestEvent): Promise<Response> {
	try {
		return await answer(event);
	} catch (cause) {
		if (cause instanceof ApiError) return refuse(cause);
		// From what the pages use too, which says it like this.
		if (isHttpError(cause, 404)) return refuse(new ApiError('not_found', 'Not found.'));
		console.error('A request to the API failed.', cause);
		return refuse(new ApiError('internal_error', 'Something went wrong on the server.'));
	}
}

async function answer({ request, url }: RequestEvent): Promise<Response> {
	const path = url.pathname.slice(API_BASE.length);
	const { method } = request;

	if (path === DOCUMENT_PATH) {
		if (method !== 'GET') throw notAllowed(['GET']);
		document ??= JSON.stringify(openApiDocument(ORIGIN));
		return new Response(document, { headers: { 'content-type': 'application/json' } });
	}

	const matching = routes.filter(({ pattern }) => pattern.test(path));
	if (matching.length === 0) throw new ApiError('not_found', 'The API has no such address.');
	const route = matching.find(({ operation }) => operation.method === method);
	if (!route) throw notAllowed(matching.map(({ operation }) => operation.method));
	const { operation } = route;

	const holder = findHolder(request.headers);
	if (!holder) {
		throw new ApiError(
			'unauthorized',
			'Send a valid API key or access token in the header `Authorization: Bearer …`.',
			undefined,
			{ 'www-authenticate': 'Bearer' }
		);
	}

	const values = route.pattern.exec(path)!.slice(1);
	const result = await perform(route.id, holder, {
		params: Object.fromEntries(route.names.map((name, index) => [name, decode(values[index])])),
		query: Object.fromEntries(url.searchParams),
		body: () => readJson(request)
	});

	if (!operation.response) return new Response(null, { status: 204, headers: { ...noStore } });
	return json(result, operation.created ? 201 : 200);
}

const noStore = { 'cache-control': 'no-store' };

const json = (body: unknown, status: number, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', ...noStore, ...headers }
	});

function refuse({ status, code, message, issues, headers }: ApiError): Response {
	return json({ error: { code, message, ...(issues && { issues }) } }, status, headers);
}

const notAllowed = (allowed: string[]) =>
	new ApiError('method_not_allowed', `This address only takes ${allowed.join(', ')}.`, undefined, {
		allow: allowed.join(', ')
	});

function decode(value: string): string {
	try {
		return decodeURIComponent(value);
	} catch {
		throw new ApiError('not_found', 'The API has no such address.');
	}
}

async function readJson(request: Request): Promise<unknown> {
	try {
		return await request.json();
	} catch {
		throw new ApiError('invalid_request', 'Send the body as JSON.');
	}
}
