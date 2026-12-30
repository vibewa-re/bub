import { fail, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { requireMember, requireUser } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { domain } from '#lib/server/db/schema.ts';
import { canHoldLinks, listDomains } from '#lib/server/domains.ts';
import { text } from '#lib/server/form.ts';
import { listFolders, listTags } from '#lib/server/labels.ts';
import { readLinkForm, saveLink } from '#lib/server/links.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => {
	const org = requireMember(event, 'editor');
	const domains = listDomains(org.id);
	if (domains.length === 0) redirect(303, `/o/${org.slug}/domains`);
	return { domains, folders: listFolders(org.id), tags: listTags(org.id) };
};

export const actions: Actions = {
	default: async (event) => {
		const org = requireMember(event, 'editor');
		const data = await event.request.formData();
		const link = readLinkForm(data);
		const values = {
			destination: link.destination,
			indexable: link.indexable,
			paths: link.paths,
			folderId: link.folderId,
			tagIds: link.tagIds,
			domain: text(data, 'domain')
		};

		const owned = db
			.select({ id: domain.id })
			.from(domain)
			.where(and(eq(domain.id, values.domain), canHoldLinks(org.id)))
			.get();
		if (!owned) return fail(400, { message: 'Choose a domain.', values });

		const saved = await saveLink(owned.id, { userId: requireUser(event.locals).id }, link);
		if ('message' in saved) {
			return fail(saved.status === 404 ? 404 : 400, { message: saved.message, values });
		}

		redirect(303, `/o/${org.slug}`);
	}
};
