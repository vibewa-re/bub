import { fail } from '@sveltejs/kit';
import { and, asc, count, eq } from 'drizzle-orm';
import { tagColors } from '#lib/labels.ts';
import { requireMember } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { linkTag, tag } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';
import { checkName, nameKey } from '#lib/server/labels.ts';
import { paginate } from '#lib/server/paging.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const org = requireMember(event);
	const paging = paginate(event.url, await db.$count(tag, eq(tag.organizationId, org.id)));
	return {
		paging,
		tags: db
			.select({ id: tag.id, name: tag.name, color: tag.color, links: count(linkTag.linkId) })
			.from(tag)
			.leftJoin(linkTag, eq(linkTag.tagId, tag.id))
			.where(eq(tag.organizationId, org.id))
			.groupBy(tag.id)
			.orderBy(asc(tag.nameKey))
			.limit(paging.limit)
			.offset(paging.offset)
			.all()
	};
};

/** What a form says about a tag, or why that can't be saved. `id` is the tag to change. */
function readTag(data: FormData, organizationId: string, id?: string) {
	const name = text(data, 'name').trim();
	const message = checkName(tag, organizationId, name, id);
	if (message) return { message };
	const color = tagColors.find((color) => color === text(data, 'color'));
	return color
		? { values: { name, nameKey: nameKey(name), color } }
		: { message: 'Choose a color.' };
}

export const actions: Actions = {
	add: async (event) => {
		const org = requireMember(event, 'editor');
		const { values, message } = readTag(await event.request.formData(), org.id);
		if (!values) return fail(400, { message });
		db.insert(tag)
			.values({ organizationId: org.id, ...values })
			.run();
	},
	save: async (event) => {
		const org = requireMember(event, 'editor');
		const data = await event.request.formData();
		const id = text(data, 'id');
		const { values, message } = readTag(data, org.id, id);
		if (!values) return fail(400, { message });
		const { changes } = db
			.update(tag)
			.set(values)
			.where(and(eq(tag.id, id), eq(tag.organizationId, org.id)))
			.run();
		if (changes === 0) return fail(404, { message: 'This tag was not found.' });
	},
	delete: async (event) => {
		const org = requireMember(event, 'editor');
		const id = text(await event.request.formData(), 'id');
		db.delete(tag)
			.where(and(eq(tag.id, id), eq(tag.organizationId, org.id)))
			.run();
	}
};
