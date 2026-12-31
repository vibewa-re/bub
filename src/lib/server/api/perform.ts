import type * as z from 'zod';
import { allows } from '#lib/api/keys.ts';
import { operations, type Operation, type OperationId } from '#lib/api/operations.ts';
import { ApiError } from './errors.ts';
import { handlers } from './handlers.ts';
import type { Holder } from './holder.ts';

/**
 * Does what an operation is for, in the name of whoever asks, and returns its answer the way the
 * description promises it. Refuses with an `ApiError` if they may not, or if what they sent isn't
 * what the operation takes. Requests to the API and over MCP both end up here.
 */
export async function perform(
	id: OperationId,
	holder: Holder,
	sent: { params?: unknown; query?: unknown; body?: () => unknown }
): Promise<unknown> {
	const operation: Operation = operations[id];
	if (!allows(holder.scopes, operation.scope)) {
		throw new ApiError(
			'forbidden',
			holder.userId === null
				? `This API key lacks the scope \`${operation.scope}\`.`
				: `This needs the scope \`${operation.scope}\`, which the app wasn't given or the member's role doesn't allow.`
		);
	}

	const input = {
		holder,
		params: check(operation.params, sent.params),
		query: check(operation.query, sent.query),
		body: operation.body ? check(operation.body, await sent.body?.()) : undefined
	};
	const result = await (handlers[id] as (input: unknown) => unknown)(input);
	// Leaves out whatever the description doesn't promise, and fails if something promised is missing.
	return operation.response?.parse(result);
}

/** Reads a part of the request as the operation describes it, or refuses the request. */
function check(schema: z.ZodType | undefined, value: unknown): unknown {
	if (!schema) return undefined;
	const { success, data, error } = schema.safeParse(value);
	if (success) return data;
	const issues = error.issues.map(({ path, message }) => ({ path: path.join('.'), message }));
	const [first] = issues;
	throw new ApiError(
		'invalid_request',
		first.path ? `${first.path}: ${first.message}` : first.message,
		issues
	);
}
