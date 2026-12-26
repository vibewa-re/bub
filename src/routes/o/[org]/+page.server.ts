import { and, desc, eq, isNotNull } from 'drizzle-orm';
import { requireMember } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { click, domain, link, linkPath } from '#lib/server/db/schema.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const org = requireMember(event);

	const links = db
		.select({
			id: link.id,
			hostname: domain.hostname,
			path: linkPath.path,
			destination: link.destination,
			paths: db.$count(linkPath, eq(linkPath.linkId, link.id)),
			clicks: db.$count(click, and(eq(click.linkId, link.id), eq(click.bot, false)))
		})
		.from(link)
		.innerJoin(domain, eq(domain.id, link.domainId))
		.innerJoin(linkPath, and(eq(linkPath.linkId, link.id), eq(linkPath.position, 0)))
		.where(eq(domain.organizationId, org.id))
		.orderBy(desc(link.createdAt))
		.all();

	const usable = and(eq(domain.organizationId, org.id), isNotNull(domain.verifiedAt));
	return { links, hasDomain: (await db.$count(domain, usable)) > 0 };
};
