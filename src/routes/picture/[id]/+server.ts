import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { requireUser } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { picture } from '#lib/server/db/schema.ts';
import { pictureResponse } from '#lib/server/pictures.ts';
import type { RequestHandler } from './$types';

/** A picture someone chose. Only pages that show it know its id, which changes with the picture. */
export const GET: RequestHandler = ({ locals, params }) => {
	requireUser(locals);
	const found = db
		.select({ type: picture.type, data: picture.data })
		.from(picture)
		.where(eq(picture.id, params.id))
		.get();
	if (!found) error(404, 'Not found');

	return pictureResponse(found);
};
