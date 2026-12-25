import { fail } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';

/** Turns a Better Auth refusal into a form message and lets real failures through. */
export async function refusalAsFailure(call: Promise<unknown>) {
	try {
		await call;
	} catch (cause) {
		if (cause instanceof APIError) return fail(cause.statusCode, { message: cause.message });
		throw cause;
	}
}
