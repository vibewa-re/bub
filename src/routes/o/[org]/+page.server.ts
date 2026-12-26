import {
	and,
	count as rowCount,
	desc,
	eq,
	exists,
	isNotNull,
	or,
	sql,
	type SQLWrapper
} from 'drizzle-orm';
import { requireMember } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { clickCount, domain, link, linkPath } from '#lib/server/db/schema.ts';
import type { PageServerLoad } from './$types';

const PAGE_SIZE = 25;

export const load: PageServerLoad = async (event) => {
	const org = requireMember(event);
	const search = event.url.searchParams.get('q')?.trim() ?? '';
	const found = and(eq(domain.organizationId, org.id), search ? matches(search) : undefined);

	const { count } = db
		.select({ count: rowCount() })
		.from(link)
		.innerJoin(domain, eq(domain.id, link.domainId))
		.where(found)
		.get()!;
	const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
	const requested = Math.floor(Number(event.url.searchParams.get('page'))) || 1;
	const page = Math.min(Math.max(1, requested), pages);

	const links = db
		.select({
			id: link.id,
			hostname: domain.hostname,
			path: linkPath.path,
			destination: link.destination,
			paths: db.$count(linkPath, eq(linkPath.linkId, link.id)),
			clicks: sql<number>`(select coalesce(sum(${clickCount.clicks}), 0) from ${clickCount} where ${eq(clickCount.linkId, link.id)})`
		})
		.from(link)
		.innerJoin(domain, eq(domain.id, link.domainId))
		.innerJoin(linkPath, and(eq(linkPath.linkId, link.id), eq(linkPath.position, 0)))
		.where(found)
		.orderBy(desc(link.createdAt), desc(link.id))
		.limit(PAGE_SIZE)
		.offset((page - 1) * PAGE_SIZE)
		.all();

	const usable = and(eq(domain.organizationId, org.id), isNotNull(domain.verifiedAt));
	return { links, search, count, page, pages, hasDomain: (await db.$count(domain, usable)) > 0 };
};

/** Finds text in a link's destination, or in its address on the short domain with any of its paths. */
function matches(search: string) {
	const address = sql`${domain.hostname} || '/' || ${linkPath.path}`;
	return or(
		contains(link.destination, search),
		exists(
			db
				.select({ linkId: linkPath.linkId })
				.from(linkPath)
				.where(and(eq(linkPath.linkId, link.id), contains(address, readable(search))))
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
