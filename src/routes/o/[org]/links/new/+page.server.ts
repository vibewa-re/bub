import { fail, redirect } from '@sveltejs/kit';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import { requireMember, requireUser } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { domain } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';
import { readLinkForm, saveLink } from '#lib/server/links.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => {
	const org = requireMember(event, 'editor');
	const domains = db
		.select({ id: domain.id, hostname: domain.hostname })
		.from(domain)
		.where(and(eq(domain.organizationId, org.id), isNotNull(domain.verifiedAt)))
		.orderBy(asc(domain.hostname))
		.all();
	if (domains.length === 0) redirect(303, `/o/${org.slug}/domains`);
	return { domains };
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
			domain: text(data, 'domain')
		};

		const owned = db
			.select({ id: domain.id })
			.from(domain)
			.where(
				and(
					eq(domain.id, values.domain),
					eq(domain.organizationId, org.id),
					isNotNull(domain.verifiedAt)
				)
			)
			.get();
		if (!owned) return fail(400, { message: 'Choose a domain.', values });

		const error = await saveLink(owned.id, { userId: requireUser(event.locals).id }, link);
		if (error) return fail(error.status ?? 400, { message: error.message, values });

		redirect(303, `/o/${org.slug}`);
	}
};
