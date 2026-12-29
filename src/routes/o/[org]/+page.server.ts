import {
	and,
	count as rowCount,
	desc,
	eq,
	exists,
	inArray,
	isNull,
	or,
	sql,
	type SQL,
	type SQLWrapper
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { NO_FOLDER } from '#lib/labels.ts';
import { requireMember } from '#lib/server/access.ts';
import { clicksPerLink } from '#lib/server/click-store.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, link, linkPath, linkTag, user } from '#lib/server/db/schema.ts';
import { listDomains } from '#lib/server/domains.ts';
import { listFolders, listTags, tagsOf } from '#lib/server/labels.ts';
import {
	addressesOf,
	creatorColumns,
	creatorOf,
	linkOptions,
	linkState
} from '#lib/server/links.ts';
import { avatarUrl } from '#lib/server/pictures.ts';
import { paginate } from '#lib/server/paging.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const org = requireMember(event);
	const search = event.url.searchParams.get('q')?.trim() ?? '';
	const hostname = event.url.searchParams.get('domain') ?? '';
	const creator = event.url.searchParams.get('creator') ?? '';
	const folder = event.url.searchParams.get('folder') ?? '';
	const tagIds = [...new Set(event.url.searchParams.get('tag')?.split(','))].filter(Boolean);
	const found = and(
		eq(domain.organizationId, org.id),
		hostname ? hasAddress(eq(pathDomain.hostname, hostname)) : undefined,
		creator ? eq(link.createdBy, creator) : undefined,
		folder ? inFolder(folder) : undefined,
		tagIds.length > 0 ? hasTags(tagIds) : undefined,
		search ? matches(search) : undefined
	);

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
		search,
		hostname,
		creator,
		creators,
		folder,
		folders: listFolders(org.id),
		tagIds,
		tags: listTags(org.id),
		paging,
		domains: listDomains(org.id)
	};
};

/** The domain that a path is on, which for an alias can be another one than its link's. */
const pathDomain = alias(domain, 'path_domain');

/** Whether any of a link's addresses, the main one or an alias, meets a condition. */
const hasAddress = (condition: SQL) =>
	exists(
		db
			.select({ linkId: linkPath.linkId })
			.from(linkPath)
			.innerJoin(pathDomain, eq(pathDomain.id, linkPath.domainId))
			.where(and(eq(linkPath.linkId, link.id), condition))
	);

const inFolder = (folder: string) =>
	folder === NO_FOLDER ? isNull(link.folderId) : eq(link.folderId, folder);

/** Whether a link has every one of the tags. */
const hasTags = (tagIds: string[]) =>
	eq(
		db.$count(linkTag, and(eq(linkTag.linkId, link.id), inArray(linkTag.tagId, tagIds))),
		tagIds.length
	);

/** Finds text in a link's destination, or in any of its addresses, also those on mirrors. */
function matches(search: string) {
	const text = readable(search);
	const mirror = alias(domain, 'mirror');
	const mirrored = db
		.select({ id: mirror.id })
		.from(mirror)
		.where(
			and(
				eq(mirror.mirrorOf, pathDomain.id),
				contains(sql`${mirror.hostname} || '/' || ${linkPath.path}`, text)
			)
		);
	return or(
		contains(link.destination, search),
		hasAddress(
			or(contains(sql`${pathDomain.hostname} || '/' || ${linkPath.path}`, text), exists(mirrored))!
		)
	);
}

function contains(value: SQLWrapper, search: string) {
	return sql`instr(lower(${value}), ${search.toLowerCase()}) > 0`;
}

/** Turns a copied short link into the form it is stored in: without scheme and encoding. */
function readable(address: string): string {
	const bare = address.replace(/^https?:\/\//i, '');
	try {
		return decodeURIComponent(bare);
	} catch {
		return bare;
	}
}
