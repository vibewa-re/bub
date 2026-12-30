import { fail, redirect } from '@sveltejs/kit';
import { asc, eq, isNotNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { requireMember } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, linkPath, organization } from '#lib/server/db/schema.ts';
import { addDomain, listDomains, readMirror } from '#lib/server/domains.ts';
import { text } from '#lib/server/form.ts';
import { paginate } from '#lib/server/paging.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const org = requireMember(event);
	const paging = paginate(event.url, await db.$count(domain, eq(domain.organizationId, org.id)));
	const mirrored = alias(domain, 'mirrored');
	return {
		paging,
		/** What a new domain can mirror. */
		mirrorable: org.canAdmin ? listDomains(org.id) : [],
		// The join looks redundant, but without one Drizzle drops the table prefix
		// from `domain.id` and the link count compares the wrong columns.
		domains: db
			.select({
				id: domain.id,
				hostname: domain.hostname,
				verified: isNotNull(domain.verifiedAt).mapWith(Boolean),
				mirrors: mirrored.hostname,
				/** The links with any address on the domain, like the filter of the links page. */
				links: sql<number>`(select count(distinct ${linkPath.linkId}) from ${linkPath} where ${eq(linkPath.domainId, domain.id)})`
			})
			.from(domain)
			.innerJoin(organization, eq(organization.id, domain.organizationId))
			.leftJoin(mirrored, eq(mirrored.id, domain.mirrorOf))
			.where(eq(organization.id, org.id))
			.orderBy(asc(domain.hostname))
			.limit(paging.limit)
			.offset(paging.offset)
			.all()
	};
};

export const actions: Actions = {
	default: async (event) => {
		const org = requireMember(event, 'admin');
		const data = await event.request.formData();
		const input = text(data, 'hostname');
		const mirrorOf = readMirror(data) ?? null;

		const added = addDomain(org.id, input, mirrorOf);
		if ('message' in added) return fail(400, { message: added.message, hostname: input });

		redirect(303, `/o/${org.slug}/domains/${added.id}`);
	}
};
