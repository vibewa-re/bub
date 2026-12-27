import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { requireUser } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import { getGravatar } from '#lib/server/gravatar.ts';
import { getSettings } from '#lib/server/settings.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params }) => {
	requireUser(locals);
	const owner =
		getSettings().showGravatars &&
		db.select({ email: user.email }).from(user).where(eq(user.id, params.user)).get();
	const picture = owner ? await getGravatar(owner.email) : null;
	if (!picture) error(404, 'Not found');

	return new Response(picture.bytes, {
		headers: {
			'content-type': picture.type,
			'cache-control': 'private, max-age=3600',
			'x-content-type-options': 'nosniff'
		}
	});
};
