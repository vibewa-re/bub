import { error, fail, redirect } from '@sveltejs/kit';
import { and, asc, count, eq } from 'drizzle-orm';
import { requireMember, type Role } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { click, domain, link, linkPath } from '#lib/server/db/schema.ts';
import { readLinkForm, saveLink } from '#lib/server/links.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

function requireLink(event: Pick<RequestEvent, 'locals' | 'params'>, atLeast?: Role) {
	const org = requireMember(event, atLeast);
	const found = db
		.select({
			id: link.id,
			domainId: link.domainId,
			destination: link.destination,
			indexable: link.indexable,
			hostname: domain.hostname
		})
		.from(link)
		.innerJoin(domain, eq(domain.id, link.domainId))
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

	const clicks = new Map(
		db
			.select({ path: click.path, count: count() })
			.from(click)
			.where(eq(click.linkId, found.id))
			.groupBy(click.path)
			.all()
			.map((row) => [row.path, row.count])
	);

	// Clicks outlive their path, so paths that were removed still get a row.
	const removed = [...clicks.keys()].filter((path) => !paths.includes(path));
	return {
		link: {
			hostname: found.hostname,
			destination: found.destination,
			indexable: found.indexable,
			paths
		},
		clicks: [...paths, ...removed].map((path, index) => ({
			path,
			count: clicks.get(path) ?? 0,
			removed: index >= paths.length
		}))
	};
};

export const actions: Actions = {
	save: async (event) => {
		const { link: found } = requireLink(event, 'editor');
		const values = readLinkForm(await event.request.formData());
		const failure = saveLink(found.domainId, found.id, values);
		if (failure) return fail(400, { ...failure, values });
	},
	delete: (event) => {
		const { org, link: found } = requireLink(event, 'editor');
		db.delete(link).where(eq(link.id, found.id)).run();
		redirect(303, `/o/${org.slug}`);
	}
};
