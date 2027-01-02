/**
 * Lets programs that speak the Model Context Protocol do what the API offers, with one tool for
 * each of its operations. Every request stands alone: there are no sessions and no streams, so
 * bub answers each `POST` with a single JSON-RPC message.
 */
import { ORIGIN } from '$app/env/private';
import { isHttpError, type RequestEvent } from '@sveltejs/kit';
import * as z from 'zod';
import { allows, MCP_PATH } from '#lib/api/keys.ts';
import { guides } from '#lib/docs.ts';
import { operations, type Operation, type OperationId } from '#lib/api/operations.ts';
import { OAUTH_PATHS } from '#lib/oauth.ts';
import { ApiError } from './api/errors.ts';
import { findHolder, type Holder } from './api/holder.ts';
import { perform } from './api/perform.ts';

/** The versions of the protocol that bub speaks, newest first. */
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];

/** What browsers need to hear before they let a website talk to this. No cookie is involved. */
export const cors = {
	'access-control-allow-origin': '*',
	'access-control-allow-methods': 'GET, POST, OPTIONS',
	'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version',
	'access-control-expose-headers': 'www-authenticate',
	'access-control-max-age': '86400'
};

const shapeOf = (schema: z.ZodType | undefined): Record<string, z.ZodType> =>
	schema instanceof z.ZodObject ? schema.shape : {};

type Tool = {
	id: OperationId;
	operation: Operation;
	/** Which arguments are the parameters of the address and which are its query. The rest is the body. */
	params: string[];
	query: string[];
	definition: Record<string, unknown>;
};

/** `listLinks` becomes `list_links`, which is how tools are usually called. */
const toolName = (id: string) => id.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

const tools = new Map<string, Tool>(
	Object.entries<Operation>(operations).map(([id, operation]) => {
		const params = shapeOf(operation.params);
		const query = shapeOf(operation.query);
		const { $schema, ...inputSchema } = z.toJSONSchema(
			z.strictObject({ ...params, ...query, ...shapeOf(operation.body) }),
			{
				io: 'input',
				reused: 'inline',
				// What comes in an address is text there. Here it can be anything that reads the same.
				unrepresentable: 'any',
				override: ({ jsonSchema }) => {
					if (jsonSchema.format === 'date-time' || jsonSchema.format === 'date')
						delete jsonSchema.pattern;
					if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER) delete jsonSchema.maximum;
				}
			}
		);
		void $schema;
		const name = toolName(id);
		const reads = operation.method === 'GET';
		return [
			name,
			{
				id: id as OperationId,
				operation,
				params: Object.keys(params),
				query: Object.keys(query),
				definition: {
					name,
					title: operation.summary,
					description: [operation.summary + '.', operation.description].filter(Boolean).join(' '),
					inputSchema,
					annotations: {
						readOnlyHint: reads,
						destructiveHint: operation.method === 'DELETE',
						idempotentHint: operation.method !== 'POST',
						openWorldHint: false
					}
				}
			}
		];
	})
);

/** The one tool that is no operation of the API: it only says where the documentation is. */
const guideTool = {
	name: 'get_guide',
	title: 'Find the documentation',
	description:
		'Find the documentation. Returns links to the guides of bub, as Markdown, and what each is ' +
		'about, such as how to receive webhooks and verify them.',
	inputSchema: { type: 'object', properties: {}, additionalProperties: false },
	annotations: {
		readOnlyHint: true,
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: false
	}
};

/** What each tool is for, for the page that tells people about them. */
export const toolList = [
	...[...tools.values()].map(({ definition, operation }) => ({
		name: definition.name as string,
		summary: operation.summary,
		scope: operation.scope
	})),
	{ name: guideTool.name, summary: guideTool.title, scope: null }
];

type Id = string | number | null;

/** Ends a request with a JSON-RPC error. */
class RpcError extends Error {
	readonly code: number;

	constructor(code: number, message: string) {
		super(message);
		this.code = code;
	}
}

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

const failure = (id: Id, { code, message }: RpcError, status = 200) =>
	json({ jsonrpc: '2.0', id, error: { code, message } }, status);

export async function serveMcp({ request }: RequestEvent): Promise<Response> {
	if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
	// A `GET` would open a stream for what the server has to say by itself, which is nothing.
	if (request.method !== 'POST') {
		return new Response(null, { status: 405, headers: { allow: 'POST, OPTIONS', ...cors } });
	}

	const holder = findHolder(request.headers);
	if (!holder) {
		// Tells programs where to learn how people log in, which is how they find the OAuth server.
		const metadata = `resource_metadata="${ORIGIN}${OAUTH_PATHS.resource}${MCP_PATH}"`;
		const sent = request.headers.has('authorization');
		return json(
			{ error: 'unauthorized', error_description: 'Send an access token or an API key.' },
			401,
			{ 'www-authenticate': `Bearer ${sent ? 'error="invalid_token", ' : ''}${metadata}` }
		);
	}

	const version = request.headers.get('mcp-protocol-version');
	if (version && !VERSIONS.includes(version)) {
		return failure(null, new RpcError(-32600, `Unsupported protocol version ${version}.`), 400);
	}

	let message: unknown;
	try {
		message = await request.json();
	} catch {
		return failure(null, new RpcError(-32700, 'Send a JSON-RPC message as JSON.'), 400);
	}
	if (typeof message !== 'object' || message === null || Array.isArray(message)) {
		return failure(null, new RpcError(-32600, 'Send a single JSON-RPC message.'), 400);
	}
	const { id, method, params } = message as { id?: unknown; method?: unknown; params?: unknown };
	// Notifications and answers to questions that bub never asks need nothing in return.
	if (typeof method !== 'string' || id === undefined) {
		return new Response(null, { status: 202, headers: cors });
	}
	if (typeof id !== 'string' && typeof id !== 'number') {
		return failure(null, new RpcError(-32600, 'The `id` has to be a string or a number.'), 400);
	}

	try {
		const result = await answer(holder, method, isRecord(params) ? params : {});
		return json({ jsonrpc: '2.0', id, result });
	} catch (cause) {
		if (cause instanceof RpcError) return failure(id, cause);
		console.error('A request over MCP failed.', cause);
		return failure(id, new RpcError(-32603, 'Something went wrong on the server.'));
	}
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

async function answer(holder: Holder, method: string, params: Record<string, unknown>) {
	switch (method) {
		case 'initialize': {
			const asked = params.protocolVersion;
			return {
				protocolVersion: VERSIONS.find((version) => version === asked) ?? VERSIONS[0],
				capabilities: { tools: {} },
				serverInfo: { name: 'bub', title: 'bub', version: '1.0.0' },
				instructions:
					`Manages the short links of the organization "${holder.organization.name}" on the ` +
					`link shortener at ${ORIGIN}: its links, the folders and tags that sort them, its ` +
					'domains and how often links were clicked. A link needs the id of a verified domain, ' +
					'which `list_domains` has. To write code that receives webhooks from bub and verifies ' +
					'them, read what `get_guide` points to first.'
			};
		}
		case 'ping':
			return {};
		case 'tools/list':
			return {
				tools: [
					...[...tools.values()]
						.filter(({ operation }) => allows(holder.scopes, operation.scope))
						.map(({ definition }) => definition),
					guideTool
				]
			};
		case 'tools/call':
			return callTool(holder, params);
		default:
			throw new RpcError(-32601, `bub has no method called ${method}.`);
	}
}

/** What a tool has to say, as text. Problems go to the model too, so that it can try something else. */
const said = (text: string, isError = false) => ({ content: [{ type: 'text', text }], isError });

const asText = (value: unknown) =>
	Array.isArray(value)
		? value.join(',')
		: typeof value === 'string'
			? value
			: JSON.stringify(value);

async function callTool(holder: Holder, { name, arguments: sent }: Record<string, unknown>) {
	if (name === guideTool.name) return said(JSON.stringify({ guides }));
	const tool = typeof name === 'string' ? tools.get(name) : undefined;
	if (!tool) throw new RpcError(-32602, `bub has no tool called ${String(name)}.`);
	const rest = { ...(isRecord(sent) ? sent : {}) };

	const take = (names: string[]) =>
		Object.fromEntries(
			names.flatMap((name) => {
				const value = rest[name];
				delete rest[name];
				return value === undefined || value === null ? [] : [[name, value]];
			})
		);
	const params = take(tool.params);
	// As it would be in an address: text, with lists separated by commas.
	const query = Object.fromEntries(
		Object.entries(take(tool.query)).map(([name, value]) => [name, asText(value)])
	);

	try {
		const result = await perform(tool.id, holder, {
			params,
			// Whatever isn't known ends up where the operation is strict about it.
			query: tool.operation.body ? query : { ...rest, ...query },
			body: () => rest
		});
		return said(result === undefined ? 'Done.' : JSON.stringify(result));
	} catch (cause) {
		// From what the pages use too, which says it like this.
		if (isHttpError(cause, 404)) return said('Not found.', true);
		if (!(cause instanceof ApiError) || cause.code === 'internal_error') throw cause;
		return said(cause.message, true);
	}
}
