import type { ErrorCode } from '#lib/api/operations.ts';

const statuses = {
	invalid_request: 400,
	unauthorized: 401,
	forbidden: 403,
	not_found: 404,
	method_not_allowed: 405,
	conflict: 409,
	internal_error: 500
} satisfies Record<ErrorCode, number>;

export type Issue = { path: string; message: string };

/** Ends a request with an answer that says what went wrong. */
export class ApiError extends Error {
	readonly code: ErrorCode;
	readonly issues: Issue[] | undefined;
	readonly headers: Record<string, string>;

	constructor(
		code: ErrorCode,
		message: string,
		issues?: Issue[],
		headers: Record<string, string> = {}
	) {
		super(message);
		this.code = code;
		this.issues = issues;
		this.headers = headers;
	}

	get status(): number {
		return statuses[this.code];
	}
}

export const notFound = (what: string) => new ApiError('not_found', `There is no such ${what}.`);
