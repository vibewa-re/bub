import { fail } from '@sveltejs/kit';
import { and, asc, count, eq, isNull } from 'drizzle-orm';
import { requireMember } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, folder, link } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';
import { checkName, nameKey } from '#lib/server/labels.ts';
import { paginate } from '#lib/server/paging.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const org = requireMember(event);
	const paging = paginate(event.url, await db.$count(folder, eq(folder.organizationId, org.id)));
	return {
		paging,
		folders: db
			.select({ id: folder.id, name: folder.name, links: count(link.id) })
			.from(folder)
			.leftJoin(link, eq(link.folderId, folder.id))
			.where(eq(folder.organizationId, org.id))
			.groupBy(folder.id)
			.orderBy(asc(folder.nameKey))
			.limit(paging.limit)
			.offset(paging.offset)
			.all(),
		/** How many links have no folder. */
		uncategorized: db
			.select({ links: count() })
			.from(link)
			.innerJoin(domain, eq(domain.id, link.domainId))
			.where(and(eq(domain.organizationId, org.id), isNull(link.folderId)))
			.get()!.links
	};
};

export const actions: Actions = {
	add: async (event) => {
		const org = requireMember(event, 'editor');
		const name = text(await event.request.formData(), 'name').trim();
		const message = checkName(folder, org.id, name);
		if (message) return fail(400, { message });
		db.insert(folder)
			.values({ organizationId: org.id, name, nameKey: nameKey(name) })
			.run();
	},
	save: async (event) => {
		const org = requireMember(event, 'editor');
		const data = await event.request.formData();
		const id = text(data, 'id');
		const name = text(data, 'name').trim();
		const message = checkName(folder, org.id, name, id);
		if (message) return fail(400, { message });
		const { changes } = db
			.update(folder)
			.set({ name, nameKey: nameKey(name) })
			.where(and(eq(folder.id, id), eq(folder.organizationId, org.id)))
			.run();
		if (changes === 0) return fail(404, { message: 'This folder was not found.' });
	},
	delete: async (event) => {
		const org = requireMember(event, 'editor');
		const id = text(await event.request.formData(), 'id');
		db.delete(folder)
			.where(and(eq(folder.id, id), eq(folder.organizationId, org.id)))
			.run();
	}
};
