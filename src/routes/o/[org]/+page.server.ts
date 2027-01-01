import { count as rowCount, desc, eq, sql } from 'drizzle-orm';
import { requireMember } from '#lib/server/access.ts';
import { clicksPerLink } from '#lib/server/click-store.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, link, user } from '#lib/server/db/schema.ts';
import { listDomains } from '#lib/server/domains.ts';
import { listFolders, listTags, tagsOf } from '#lib/server/labels.ts';
import { readFilters } from '#lib/server/link-search.ts';
import {
	addressesOf,
	creatorColumns,
	creatorOf,
	linkOptions,
	linkState
} from '#lib/server/links.ts';
import { avatarUrl } from '#lib/server/pictures.ts';
import { paginate } from '#lib/server/paging.ts';
import { selectionActions } from '#lib/server/selected-links.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const org = requireMember(event);
	const { found, ...filters } = readFilters(org.id, event.url.searchParams);

	const { count } = db
		.select({ count: rowCount() })
		.from(link)
		.innerJoin(domain, eq(domain.id, link.domainId))
		.where(found)
		.get()!;
	const paging = paginate(event.url, count);

	const rows = db
		.select({
			id: link.id,
			destination: link.destination,
			...linkOptions,
			...creatorColumns,
			folderId: link.folderId,
			archivedAt: link.archivedAt,
			createdAt: link.createdAt
		})
		.from(link)
		.innerJoin(domain, eq(domain.id, link.domainId))
		.leftJoin(user, eq(user.id, link.createdBy))
		.where(found)
		.orderBy(desc(link.createdAt), desc(link.id))
		.limit(paging.limit)
		.offset(paging.offset)
		.all();

	const ids = rows.map(({ id }) => id);
	const addresses = addressesOf(ids);
	const tags = tagsOf(ids);
	const clicks = await clicksPerLink(org.id, ids);
	const links = rows.map(({ creatorId, creatorName, ...row }) => ({
		...row,
		creator: creatorOf({ creatorId, creatorName }),
		state: linkState(row),
		addresses: addresses.get(row.id) ?? [],
		tags: tags.get(row.id) ?? [],
		clicks: clicks.get(row.id) ?? 0
	}));

	/** Everyone who made one of the links, also those who left since. */
	const creators = db
		.selectDistinct({ id: user.id, name: user.name })
		.from(link)
		.innerJoin(domain, eq(domain.id, link.domainId))
		.innerJoin(user, eq(user.id, link.createdBy))
		.where(eq(domain.organizationId, org.id))
		.orderBy(sql`lower(${user.name})`, user.id)
		.all()
		.map(({ id, name }) => ({ id, name, avatar: avatarUrl(id) }));

	return {
		links,
		...filters,
		creators,
		folders: listFolders(org.id),
		tags: listTags(org.id),
		paging,
		domains: listDomains(org.id)
	};
};

export const actions: Actions = selectionActions;
