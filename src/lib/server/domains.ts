import { and, asc, eq, isNotNull, isNull, ne } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { domain, linkPath } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';

/** Matches the domains of an organization that links can be on: verified ones, except mirrors. */
export const canHoldLinks = (organizationId: string) =>
	and(
		eq(domain.organizationId, organizationId),
		isNotNull(domain.verifiedAt),
		isNull(domain.mirrorOf)
	);

/** The domains to choose from for links, and for mirrors. */
export const listDomains = (organizationId: string) =>
	db
		.select({ id: domain.id, hostname: domain.hostname })
		.from(domain)
		.where(canHoldLinks(organizationId))
		.orderBy(asc(domain.hostname))
		.all();

/** The domains that mirror another one, verified or not. */
export const mirrorsOf = (domainId: string) =>
	db
		.select({ hostname: domain.hostname })
		.from(domain)
		.where(eq(domain.mirrorOf, domainId))
		.orderBy(asc(domain.hostname))
		.all()
		.map(({ hostname }) => hostname);

/** Whether a link has its main path or an alias on a domain. */
export const hasLinks = (domainId: string) =>
	db
		.select({ path: linkPath.path })
		.from(linkPath)
		.where(eq(linkPath.domainId, domainId))
		.limit(1)
		.get() !== undefined;

/** Returns why a domain can't mirror `target`, or null when it can. A new domain has no id yet. */
export function checkMirror(organizationId: string, target: string, domainId?: string) {
	const found = db
		.select({ id: domain.id })
		.from(domain)
		.where(
			and(
				eq(domain.id, target),
				canHoldLinks(organizationId),
				domainId ? ne(domain.id, domainId) : undefined
			)
		)
		.get();
	if (!found) return 'Choose a verified domain that is no mirror itself.';
	if (!domainId) return null;
	if (hasLinks(domainId)) {
		return "This domain has links or aliases. Delete them first, because a mirror can't have its own.";
	}
	const [mirror] = mirrorsOf(domainId);
	return mirror ? `${mirror} mirrors this domain, so it can't be a mirror itself.` : null;
}

/** The domain to mirror as a form sends it: null for none, or undefined when the form doesn't say. */
export function readMirror(data: FormData): string | null | undefined {
	if (!data.has('mirror')) return undefined;
	const id = text(data, 'mirror');
	return id === 'none' ? null : id;
}
