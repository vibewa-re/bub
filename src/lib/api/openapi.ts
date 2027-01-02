/** Describes the API as an OpenAPI document, worked out from the list of operations. */
import * as z from 'zod';
import { API_BASE, scopes } from './keys.ts';
import { OAUTH_PATHS } from '../oauth.ts';
import { WEBHOOK_DOCS } from '../docs.ts';
import { eventLabels, type WebhookEvent } from '../webhooks.ts';
import { ErrorBody, operations, type ErrorCode, type Operation } from './operations.ts';
import { webhookPayloads } from './webhooks.ts';

type Json = Record<string, unknown>;

/** The answers that say something went wrong, by their status. */
const problems: Record<number, { name: string; code: ErrorCode; description: string }> = {
	400: {
		name: 'InvalidRequest',
		code: 'invalid_request',
		description: "The request isn't what the operation takes."
	},
	401: {
		name: 'Unauthorized',
		code: 'unauthorized',
		description: 'The key is missing, wrong or revoked.'
	},
	403: {
		name: 'Forbidden',
		code: 'forbidden',
		description: "The key's scopes don't include this."
	},
	404: { name: 'NotFound', code: 'not_found', description: 'The organization has no such thing.' },
	409: {
		name: 'Conflict',
		code: 'conflict',
		description: 'Something else already has that address or name.'
	}
};

const description = `Manages the links of an organization on this bub instance.

## Keys

An admin creates keys on the organization's API keys page. A key belongs to the organization, so \
no address names it. Send it with every request:

    Authorization: Bearer bub_…

An app that people log in to sends an access token the same way. It gets one from the OAuth \
server of this instance, which \`/.well-known/oauth-authorization-server\` describes: with the \
authorization code flow and PKCE, for the organization that the person chooses. Such a token can \
do what that member can, or less.

A key can do everything, or be limited to scopes: ${scopes.map((scope) => `\`${scope}\``).join(', ')}. \
A \`write\` scope includes its \`read\`. Each operation says which scope it needs, and a key \
or token without it is refused with \`forbidden\`.

## Requests and answers

Bodies are JSON. Moments are ISO 8601, and those in answers are in UTC. A field that isn't set is \
\`null\`, not left out.

Errors come as \`{ "error": { "code", "message" } }\`. Go by the status and the \`code\`, because \
the wording of messages can change.

Lists that can get long answer with a \`nextCursor\`. Pass it on as \`cursor\` for what follows, \
until it is \`null\`.

## Webhooks

bub can send events to an address that an admin adds on the organization's Webhooks page. They are \
listed under \`webhooks\`. Verify every request before acting on it: compute the HMAC-SHA256 of \
\`{webhook-id}.{webhook-timestamp}.{raw body}\`, with the secret after \`whsec_\` decoded from base64 as \
the key, encode it as base64, and compare it in constant time with what follows \`v1,\` in \
\`webhook-signature\`. Refuse timestamps more than 5 minutes from now. \
[The documentation](${WEBHOOK_DOCS}) has code for that and an example to test with.

## Stability

Addresses under \`${API_BASE}\` keep working as described here. What may be added without notice: \
operations, optional parameters and fields in requests, fields in answers, values of \`code\`. \
Programs should ignore what they don't know in answers. Requests are stricter: a field or \
parameter that isn't described here is refused, so that a later meaning can't change what a \
program does. Anything that would break a program gets a new address, such as \`/api/v2\`.`;

/**
 * Turns a schema into what OpenAPI takes, and collects the ones with a name in `named`, so that
 * each is described once and programs that write code from this have a name for it.
 */
function convert(schema: z.ZodType, named: Record<string, Json>): Json {
	const { $schema, $defs, ...converted } = z.toJSONSchema(schema, {
		// Says what a request has to look like. Answers have no defaults that would differ.
		io: 'input',
		override: ({ jsonSchema }) => {
			// A page of pattern that says what the format already does.
			if (jsonSchema.format === 'date-time' || jsonSchema.format === 'date')
				delete jsonSchema.pattern;
			if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER) delete jsonSchema.maximum;
		}
	});
	void $schema;
	const relinked = JSON.parse(
		JSON.stringify({ converted, $defs: $defs ?? {} }).replaceAll(
			'"#/$defs/',
			'"#/components/schemas/'
		)
	) as { converted: Json; $defs: Record<string, Json> };
	Object.assign(named, relinked.$defs);
	return relinked.converted;
}

const jsonBody = (schema: Json) => ({ content: { 'application/json': { schema } } });

/** The parameters of an operation, each as a separate one, the way OpenAPI wants them. */
function parametersOf(schema: z.ZodObject | undefined, where: 'path' | 'query', named: Json) {
	if (!schema) return [];
	const { properties = {}, required = [] } = convert(schema, named as Record<string, Json>) as {
		properties?: Record<string, Json>;
		required?: string[];
	};
	return Object.entries(properties).map(([name, { description, ...property }]) => ({
		name,
		in: where,
		required: where === 'path' || required.includes(name),
		...(typeof description === 'string' && { description }),
		schema: property
	}));
}

/** Which statuses an operation can refuse with. */
export function refusalsOf(operation: Operation): number[] {
	const takesInput = operation.params || operation.query || operation.body;
	return [
		...(takesInput ? [400] : []),
		401,
		...(operation.scope ? [403] : []),
		...(operation.errors ?? [])
	].sort();
}

export function openApiDocument(origin: string) {
	const schemas: Record<string, Json> = {};
	const paths: Record<string, Json> = {};
	const groups = new Set<string>();

	for (const [operationId, operation] of Object.entries<Operation>(operations)) {
		groups.add(operation.group);
		const { body, response } = operation;
		const details = [
			operation.description,
			operation.scope &&
				`A key that is limited to scopes needs \`${operation.scope}\`, and so does an app.`
		].filter(Boolean);

		const scope = operation.scope ? [operation.scope] : [];

		(paths[operation.path] ??= {})[operation.method.toLowerCase()] = {
			operationId,
			tags: [operation.group],
			summary: operation.summary,
			security: [{ key: scope }, { oauth: scope }],
			...(details.length > 0 && { description: details.join(' ') }),
			parameters: [
				...parametersOf(operation.params, 'path', schemas),
				...parametersOf(operation.query, 'query', schemas)
			],
			...(body && { requestBody: { required: true, ...jsonBody(convert(body, schemas)) } }),
			responses: {
				...(response
					? {
							[operation.created ? 201 : 200]: {
								description: operation.created ? 'Created.' : 'Success.',
								...jsonBody(convert(response, schemas))
							}
						}
					: { 204: { description: 'Done. The answer is empty.' } }),
				...Object.fromEntries(
					refusalsOf(operation).map((status) => [
						status,
						{ $ref: `#/components/responses/${problems[status].name}` }
					])
				)
			}
		};
	}

	const webhooks = Object.fromEntries(
		Object.entries(webhookPayloads).map(([event, payload]) => [
			event,
			{
				post: {
					operationId: event.replace(/\.(.)/, (_, first: string) => first.toUpperCase()),
					tags: ['Webhooks'],
					summary: eventLabels[event as WebhookEvent],
					description:
						'Signed as [Standard Webhooks](https://www.standardwebhooks.com) has it, with the ' +
						'headers `webhook-id`, `webhook-timestamp` and `webhook-signature`. ' +
						`[How to verify that](${WEBHOOK_DOCS}).`,
					security: [],
					requestBody: { required: true, ...jsonBody(convert(payload, schemas)) },
					responses: {
						'2XX': { description: 'The event arrived. After any other answer, bub tries again.' }
					}
				}
			}
		])
	);

	const error = convert(ErrorBody, schemas);
	return {
		openapi: '3.1.0',
		info: { title: 'bub API', version: '1.0.0', description },
		servers: [{ url: new URL(API_BASE, origin).href }],
		security: [{ key: [] }, { oauth: [] }],
		tags: [...groups, 'Webhooks'].map((name) => ({ name })),
		paths,
		webhooks,
		components: {
			securitySchemes: {
				key: {
					type: 'http',
					scheme: 'bearer',
					description:
						"A key from the organization's API keys page. What an operation lists here are " +
						'the scopes it needs.'
				},
				oauth: {
					type: 'oauth2',
					description: 'For apps that people log in to. The token is for one organization.',
					flows: {
						authorizationCode: {
							authorizationUrl: new URL(OAUTH_PATHS.authorize, origin).href,
							tokenUrl: new URL(OAUTH_PATHS.token, origin).href,
							refreshUrl: new URL(OAUTH_PATHS.token, origin).href,
							scopes: Object.fromEntries(
								scopes.map((scope) => {
									const [area, level] = scope.split(':');
									return [scope, level === 'write' ? `Change the ${area}` : `Read the ${area}`];
								})
							)
						}
					}
				}
			},
			responses: Object.fromEntries(
				Object.values(problems).map(({ name, code, description }) => [
					name,
					{ description: `${description} The \`code\` is \`${code}\`.`, ...jsonBody(error) }
				])
			),
			schemas: Object.fromEntries(Object.entries(schemas).sort(([a], [b]) => a.localeCompare(b)))
		}
	};
}
