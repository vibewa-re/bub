import { json } from '@sveltejs/kit';
import { desc, eq } from 'drizzle-orm';
import type { SelectableLink } from '#lib/link-options.ts';
import { requireMember } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, link } from '#lib/server/db/schema.ts';
import { tagsOf } from '#lib/server/labels.ts';
import { readFilters } from '#lib/server/link-search.ts';
import { linkState } from '#lib/server/links.ts';
import type { RequestHandler } from './$types';

/** Everything that the links page has for the same search and filters, on all of its pages. */
export const GET: RequestHandler = (event) => {
	const org = requireMember(event, 'editor');
	const { found } = readFilters(org.id, event.url.searchParams);
	const tags = tagsOf(
		db
			.select({ id: link.id })
			.from(link)
			.innerJoin(domain, eq(domain.id, link.domainId))
			.where(found)
	);
	const links = db
		.select({
			id: link.id,
			folderId: link.folderId,
			archivedAt: link.archivedAt,
			startsAt: link.startsAt,
			expiresAt: link.expiresAt,
			maxUses: link.maxUses,
			uses: link.uses
		})
		.from(link)
		.innerJoin(domain, eq(domain.id, link.domainId))
		.where(found)
		.orderBy(desc(link.createdAt), desc(link.id))
		.all()
		.map((row): SelectableLink => ({
			id: row.id,
			state: linkState(row),
			folderId: row.folderId,
			tags: tags.get(row.id) ?? []
		}));
	return json(links);
};
