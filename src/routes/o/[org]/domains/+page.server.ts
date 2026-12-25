import { fail, redirect } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { requireMember } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, link, organization } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';
import { parseHostname } from '#lib/server/hostname.ts';
import { appHostname } from '#lib/server/router.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => {
	const org = requireMember(event);
	return {
		// The join looks redundant, but without one Drizzle drops the table prefix
		// from `domain.id` and the link count compares the wrong columns.
		domains: db
			.select({
				id: domain.id,
				hostname: domain.hostname,
				links: db.$count(link, eq(link.domainId, domain.id))
			})
			.from(domain)
			.innerJoin(organization, eq(organization.id, domain.organizationId))
			.where(eq(organization.id, org.id))
			.orderBy(asc(domain.hostname))
			.all()
	};
};

export const actions: Actions = {
	default: async (event) => {
		const org = requireMember(event, 'admin');
		const input = text(await event.request.formData(), 'hostname');

		const hostname = parseHostname(input);
		if (!hostname) {
			return fail(400, { message: 'Enter a domain such as go.example.com.', hostname: input });
		}
		if (hostname === appHostname) {
			return fail(400, { message: 'bub itself runs on that domain.', hostname: input });
		}

		const added = db
			.insert(domain)
			.values({ organizationId: org.id, hostname })
			.onConflictDoNothing()
			.returning({ id: domain.id })
			.get();
		if (!added) return fail(400, { message: 'That domain is already in use.', hostname: input });

		redirect(303, `/o/${org.slug}/domains/${added.id}`);
	}
};
