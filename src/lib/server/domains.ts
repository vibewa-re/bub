import { ORIGIN } from '$app/env/private';
import { isIP } from 'node:net';
import { and, asc, eq, isNotNull, isNull, ne } from 'drizzle-orm';
import { forgetLinks } from '#lib/server/click-store.ts';
import {
	getCloudflareSaasConfig,
	registerCustomHostname,
	removeCustomHostnames,
	removeCustomHostnamesWithConfig
} from '#lib/server/cloudflare-saas.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, link, linkPath } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';
import { parseHostname } from '#lib/server/hostname.ts';
import { checkOwnership, isLocal } from '#lib/server/ownership.ts';
import { announceLinks } from '#lib/server/webhooks/announce.ts';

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

/** What went wrong, and whether because something else is in the way and not the input itself. */
type Problem = { message: string; conflict?: true };

/**
 * Adds a domain to an organization, which still has to prove that it owns it, and returns its id
 * or why it can't be added.
 */
export function addDomain(
	organizationId: string,
	input: string,
	mirrorOf: string | null
): { id: string } | Problem {
	const hostname = parseHostname(input);
	// An IP address has no DNS of its own, so nobody could prove that it's theirs.
	if (!hostname || isIP(hostname)) return { message: 'Enter a domain such as go.example.com.' };
	if (hostname === new URL(ORIGIN).hostname) return { message: 'bub itself runs on that domain.' };

	const taken = db
		.select({ organizationId: domain.organizationId })
		.from(domain)
		.where(and(eq(domain.hostname, hostname), isNotNull(domain.verifiedAt)))
		.get();
	if (taken && taken.organizationId !== organizationId) {
		return { message: 'That domain is already in use.', conflict: true };
	}

	const problem = mirrorOf && checkMirror(organizationId, mirrorOf);
	if (problem) return { message: problem };

	const added = db
		.insert(domain)
		.values({
			organizationId,
			hostname,
			mirrorOf,
			verifiedAt: isLocal(hostname) ? new Date() : null
		})
		.onConflictDoNothing()
		.returning({ id: domain.id })
		.get();
	return added ?? { message: 'You already added that domain.', conflict: true };
}

/** Looks for the record that proves a claim to a domain. Returns what is in the way, if anything. */
export async function verifyDomain(claim: {
	id: string;
	hostname: string;
	verifiedAt: Date | null;
	cloudflareHostnameId?: string | null;
}): Promise<Problem | null> {
	if (!claim.verifiedAt) {
		const problem = await checkOwnership(claim);
		if (problem) return { message: problem };

		const taken = db
			.select({ id: domain.id })
			.from(domain)
			.where(and(eq(domain.hostname, claim.hostname), isNotNull(domain.verifiedAt)))
			.get();
		if (taken && taken.id !== claim.id) {
			return { message: 'Another organization here already uses this domain.', conflict: true };
		}
	}

	let cloudflareHostnameId = claim.cloudflareHostnameId ?? null;
	let registered: Awaited<ReturnType<typeof registerCustomHostname>> | null = null;
	if (!isLocal(claim.hostname) && !cloudflareHostnameId) {
		registered = await registerCustomHostname(claim.hostname);
		if (registered.error) return { message: registered.error };
		if (registered.id && registered.config) {
			const active = await getCloudflareSaasConfig();
			if (active?.zoneId === registered.config.zoneId) {
				cloudflareHostnameId = registered.id;
			} else {
				await removeCustomHostnamesWithConfig(registered.config, [registered.id]);
				registered = null;
			}
		}
	}

	const cleanupOrphan = async () => {
		if (!registered?.id || !registered.config) return;
		const stillReferenced = db
			.select({ id: domain.id })
			.from(domain)
			.where(eq(domain.cloudflareHostnameId, registered.id))
			.get();
		if (!stillReferenced) {
			await removeCustomHostnamesWithConfig(registered.config, [registered.id]);
		}
	};

	if (!claim.verifiedAt || cloudflareHostnameId !== (claim.cloudflareHostnameId ?? null)) {
		let changes: number;
		try {
			({ changes } = db
				.update(domain)
				.set({
					verifiedAt: claim.verifiedAt ?? new Date(),
					...(cloudflareHostnameId && { cloudflareHostnameId })
				})
				.where(eq(domain.id, claim.id))
				.run());
		} catch (cause) {
			await cleanupOrphan();
			if ((cause as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') {
				return { message: 'Another organization here already uses this domain.', conflict: true };
			}
			throw cause;
		}
		if (changes === 0) {
			await cleanupOrphan();
			return { message: 'This domain was deleted.' };
		}
	}
	return null;
}

/** Deletes a domain with its links, their clicks and the aliases on it. */
export async function deleteDomain(domainId: string): Promise<void> {
	const cloudflareId = db.transaction((tx) => {
		const found = tx
			.select({
				organizationId: domain.organizationId,
				cloudflareHostnameId: domain.cloudflareHostnameId
			})
			.from(domain)
			.where(eq(domain.id, domainId))
			.get();
		if (!found) return null;
		const links = tx
			.select({ id: link.id })
			.from(link)
			.where(eq(link.domainId, domainId))
			.all()
			.map(({ id }) => id);
		/** Links elsewhere, which only lose their aliases. */
		const others = tx
			.selectDistinct({ id: link.id })
			.from(linkPath)
			.innerJoin(link, eq(link.id, linkPath.linkId))
			.where(and(eq(linkPath.domainId, domainId), ne(link.domainId, domainId)))
			.all()
			.map(({ id }) => id);
		announceLinks(found.organizationId, 'link.deleted', links);
		forgetLinks(links);
		tx.delete(domain).where(eq(domain.id, domainId)).run();
		announceLinks(found.organizationId, 'link.updated', others);
		return found.cloudflareHostnameId;
	});
	if (cloudflareId) await removeCustomHostnames([cloudflareId]);
}
