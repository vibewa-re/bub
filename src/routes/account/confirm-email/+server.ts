import { redirect } from '@sveltejs/kit';
import { confirmEmailChange } from '#lib/server/email-change.ts';
import type { RequestHandler } from './$types';

/** Where the link sent to a new address leads. */
export const GET: RequestHandler = ({ locals, url }) => {
	if (!locals.user) redirect(303, '/login?confirm');
	const changed = confirmEmailChange(locals.user.id, url.searchParams.get('token') ?? '');
	redirect(303, `/account?email=${changed ? 'changed' : 'failed'}`);
};
