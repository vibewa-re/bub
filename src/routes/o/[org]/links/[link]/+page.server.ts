import { error, fail, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { requireMember, type Role } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, link, user } from '#lib/server/db/schema.ts';
import { listDomains } from '#lib/server/domains.ts';
import { text } from '#lib/server/form.ts';
import {
	addressesOf,
	creatorColumns,
	creatorOf,
	linkOptions,
	linkState,
	readLinkForm,
	saveLink
} from '#lib/server/links.ts';
import { getSettings } from '#lib/server/settings.ts';
import { linkStatistics } from '#lib/server/statistics.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

function requireLink(event: Pick<RequestEvent, 'locals' | 'params'>, atLeast?: Role) {
	const org = requireMember(event, atLeast);
	const found = db
		.select({
			id: link.id,
			domainId: link.domainId,
			destination: link.destination,
			...linkOptions,
			archivedAt: link.archivedAt,
			createdAt: link.createdAt,
			...creatorColumns,
			hostname: domain.hostname
		})
		.from(link)
		.innerJoin(domain, eq(domain.id, link.domainId))
		.leftJoin(user, eq(user.id, link.createdBy))
		.where(and(eq(link.id, event.params.link), eq(domain.organizationId, org.id)))
		.get();
	if (!found) error(404, 'Not found');
	return { org, link: found };
}

export const load: PageServerLoad = (event) => {
	const { org, link: found } = requireLink(event);

	const addresses = addressesOf([found.id]).get(found.id) ?? [];

	const requested = event.url.searchParams.get('days');
	const days = requested === '7' || requested === '30' ? Number(requested) : null;
	const statistics = linkStatistics(found, days);

	const current = addresses.map(({ hostname, path }) => `${hostname}/${path}`);
	// Clicks outlive their path, so paths that were removed still get a row.
	const removed = [...statistics.addresses.keys()].filter((address) => !current.includes(address));
	const all = [...current, ...removed];
	// The domain only matters once there are several.
	const start = `${found.hostname}/`;
	const sameDomain = all.every((address) => address.startsWith(start));
	return {
		domains: org.canEdit ? listDomains(org.id) : [],
		days,
		retentionDays: getSettings().clickRetentionDays,
		link: {
			destination: found.destination,
			indexable: found.indexable,
			hasPassword: found.hasPassword,
			maxUses: found.maxUses,
			uses: found.uses,
			startsAt: found.startsAt,
			expiresAt: found.expiresAt,
			expiredUrl: found.expiredUrl,
			state: linkState(found),
			createdAt: found.createdAt,
			creator: creatorOf(found),
			addresses
		},
		statistics: {
			...statistics,
			sameDomain,
			addresses: all.map((address, index) => ({
				label: sameDomain ? address.slice(found.hostname.length) : address,
				clicks: statistics.addresses.get(address) ?? 0,
				removed: index >= current.length
			}))
		}
	};
};

function setArchived(event: RequestEvent, archivedAt: Date | null) {
	const { link: found } = requireLink(event, 'editor');
	db.update(link).set({ archivedAt }).where(eq(link.id, found.id)).run();
}

export const actions: Actions = {
	save: async (event) => {
		const { org, link: found } = requireLink(event, 'editor');
		const data = await event.request.formData();
		const domainId = text(data, 'domain') || found.domainId;
		if (domainId !== found.domainId && !listDomains(org.id).some(({ id }) => id === domainId)) {
			return fail(400, { message: 'Choose a domain that can have links.' });
		}
		const failure = await saveLink(domainId, { linkId: found.id }, readLinkForm(data));
		if (failure) return fail(failure.status ?? 400, { message: failure.message });
	},
	archive: (event) => setArchived(event, new Date()),
	unarchive: (event) => setArchived(event, null),
	delete: (event) => {
		const { org, link: found } = requireLink(event, 'editor');
		db.delete(link).where(eq(link.id, found.id)).run();
		redirect(303, `/o/${org.slug}`);
	}
};
