import {
	and,
	asc,
	count as rowCount,
	desc,
	eq,
	exists,
	inArray,
	isNotNull,
	or,
	sql,
	type SQLWrapper
} from 'drizzle-orm';
import { requireMember } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { clickCount, domain, link, linkPath, user } from '#lib/server/db/schema.ts';
import { creatorColumns, creatorOf, linkOptions, linkState } from '#lib/server/links.ts';
import { paginate } from '#lib/server/paging.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => {
	const org = requireMember(event);
	const search = event.url.searchParams.get('q')?.trim() ?? '';
	const hostname = event.url.searchParams.get('domain') ?? '';
	const found = and(
		eq(domain.organizationId, org.id),
		hostname ? eq(domain.hostname, hostname) : undefined,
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
			hostname: domain.hostname,
			destination: link.destination,
			...linkOptions,
			...creatorColumns,
			createdAt: link.createdAt,
			clicks: sql<number>`(select coalesce(sum(${clickCount.clicks}), 0) from ${clickCount} where ${eq(clickCount.linkId, link.id)})`
		})
		.from(link)
		.innerJoin(domain, eq(domain.id, link.domainId))
		.leftJoin(user, eq(user.id, link.createdBy))
		.where(found)
		.orderBy(desc(link.createdAt), desc(link.id))
		.limit(paging.limit)
		.offset(paging.offset)
		.all();

	const paths = Map.groupBy(
		db
			.select({ linkId: linkPath.linkId, path: linkPath.path })
			.from(linkPath)
			.where(
				inArray(
					linkPath.linkId,
					rows.map(({ id }) => id)
				)
			)
			.orderBy(asc(linkPath.position))
			.all(),
		({ linkId }) => linkId
	);
	const links = rows.map(({ creatorName, creatorEmail, ...row }) => ({
		...row,
		creator: creatorOf({ creatorName, creatorEmail }),
		state: linkState(row),
		/** The main path comes first, then the aliases. */
		paths: paths.get(row.id)?.map(({ path }) => path) ?? ['']
	}));

	const domains = db
		.select({ id: domain.id, hostname: domain.hostname })
		.from(domain)
		.where(and(eq(domain.organizationId, org.id), isNotNull(domain.verifiedAt)))
		.orderBy(asc(domain.hostname))
		.all();
	return { links, search, hostname, paging, domains };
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
