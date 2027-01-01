/** What narrows a list of links down. Each of these goes into the `where` of a query on `link`. */
import { and, eq, exists, inArray, isNull, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { NO_FOLDER } from '#lib/labels.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, link, linkPath, linkTag } from '#lib/server/db/schema.ts';

/** The domain that a path is on, which for an alias can be another one than its link's. */
export const pathDomain = alias(domain, 'path_domain');

/** Whether any of a link's addresses, the main one or an alias, meets a condition. */
export const hasAddress = (condition: SQL) =>
	exists(
		db
			.select({ linkId: linkPath.linkId })
			.from(linkPath)
			.innerJoin(pathDomain, eq(pathDomain.id, linkPath.domainId))
			.where(and(eq(linkPath.linkId, link.id), condition))
	);

export const inFolder = (folder: string) =>
	folder === NO_FOLDER ? isNull(link.folderId) : eq(link.folderId, folder);

/** Whether a link has every one of the tags. */
export const hasTags = (tagIds: string[]) =>
	eq(
		db.$count(linkTag, and(eq(linkTag.linkId, link.id), inArray(linkTag.tagId, tagIds))),
		tagIds.length
	);

/** Finds text in a link's destination, or in any of its addresses, also those on mirrors. */
export function matches(search: string) {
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

/** Reads what an address of the links page searches and filters by, and the condition for that. */
export function readFilters(organizationId: string, parameters: URLSearchParams) {
	const search = parameters.get('q')?.trim() ?? '';
	const hostname = parameters.get('domain') ?? '';
	const creator = parameters.get('creator') ?? '';
	const folder = parameters.get('folder') ?? '';
	const tagIds = [...new Set(parameters.get('tag')?.split(','))].filter(Boolean);
	const found = and(
		eq(domain.organizationId, organizationId),
		hostname ? hasAddress(eq(pathDomain.hostname, hostname)) : undefined,
		creator ? eq(link.createdBy, creator) : undefined,
		folder ? inFolder(folder) : undefined,
		tagIds.length > 0 ? hasTags(tagIds) : undefined,
		search ? matches(search) : undefined
	);
	return { search, hostname, creator, folder, tagIds, found };
}
