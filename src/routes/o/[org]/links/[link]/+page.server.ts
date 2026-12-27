import { error, fail, redirect } from '@sveltejs/kit';
import { and, asc, eq } from 'drizzle-orm';
import { requireMember, type Role } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, link, linkPath, user } from '#lib/server/db/schema.ts';
import {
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
	const found = requireLink(event).link;

	const paths = db
		.select({ path: linkPath.path })
		.from(linkPath)
		.where(eq(linkPath.linkId, found.id))
		.orderBy(asc(linkPath.position))
		.all()
		.map(({ path }) => path);

	const requested = event.url.searchParams.get('days');
	const days = requested === '7' || requested === '30' ? Number(requested) : null;
	const statistics = linkStatistics(found, days);

	// Clicks outlive their path, so paths that were removed still get a row.
	const removed = [...statistics.paths.keys()].filter((path) => !paths.includes(path));
	return {
		days,
		retentionDays: getSettings().clickRetentionDays,
		link: {
			hostname: found.hostname,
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
			paths
		},
		statistics: {
			...statistics,
			paths: [...paths, ...removed].map((path, index) => ({
				path,
				clicks: statistics.paths.get(path) ?? 0,
				removed: index >= paths.length
			}))
		}
	};
};

export const actions: Actions = {
	save: async (event) => {
		const { link: found } = requireLink(event, 'editor');
		const values = readLinkForm(await event.request.formData());
		const failure = await saveLink(found.domainId, { linkId: found.id }, values);
		if (failure) return fail(failure.status ?? 400, { message: failure.message });
	},
	delete: (event) => {
		const { org, link: found } = requireLink(event, 'editor');
		db.delete(link).where(eq(link.id, found.id)).run();
		redirect(303, `/o/${org.slug}`);
	}
};
