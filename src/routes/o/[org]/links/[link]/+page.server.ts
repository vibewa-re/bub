import { error, fail, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { requireMember, type Role } from '#lib/server/access.ts';
import { analyticsOf } from '#lib/server/analytics.ts';
import { forgetLinks } from '#lib/server/click-store.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, folder, link, user } from '#lib/server/db/schema.ts';
import { listDomains } from '#lib/server/domains.ts';
import { text } from '#lib/server/form.ts';
import { listFolders, listTags, tagsOf } from '#lib/server/labels.ts';
import {
	addressesOf,
	creatorColumns,
	creatorOf,
	linkOptions,
	linkState,
	readLinkForm,
	saveLink
} from '#lib/server/links.ts';
import { announceLinks } from '#lib/server/webhooks/announce.ts';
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
			hostname: domain.hostname,
			folderId: link.folderId,
			folderName: folder.name
		})
		.from(link)
		.innerJoin(domain, eq(domain.id, link.domainId))
		.leftJoin(user, eq(user.id, link.createdBy))
		.leftJoin(folder, eq(folder.id, link.folderId))
		.where(and(eq(link.id, event.params.link), eq(domain.organizationId, org.id)))
		.get();
	if (!found) error(404, 'Not found');
	return { org, link: found };
}

export const load: PageServerLoad = async (event) => {
	const { org, link: found } = requireLink(event);

	const addresses = addressesOf([found.id]).get(found.id) ?? [];

	return {
		domains: org.canEdit ? listDomains(org.id) : [],
		folders: org.canEdit ? listFolders(org.id) : [],
		tags: org.canEdit ? listTags(org.id) : [],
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
			addresses,
			folderId: found.folderId,
			folderName: found.folderName,
			tags: tagsOf([found.id]).get(found.id) ?? []
		},
		analytics: await analyticsOf(org.id, event.url.searchParams, found.id)
	};
};

function setArchived(event: RequestEvent, archivedAt: Date | null) {
	const { org, link: found } = requireLink(event, 'editor');
	db.transaction((tx) => {
		tx.update(link).set({ archivedAt }).where(eq(link.id, found.id)).run();
		announceLinks(org.id, 'link.updated', [found.id]);
	});
}

export const actions: Actions = {
	save: async (event) => {
		const { org, link: found } = requireLink(event, 'editor');
		const data = await event.request.formData();
		const domainId = text(data, 'domain') || found.domainId;
		if (domainId !== found.domainId && !listDomains(org.id).some(({ id }) => id === domainId)) {
			return fail(400, { message: 'Choose a domain that can have links.' });
		}
		const saved = await saveLink(domainId, { linkId: found.id }, readLinkForm(data));
		if ('message' in saved) {
			return fail(saved.status === 404 ? 404 : 400, { message: saved.message });
		}
	},
	archive: (event) => setArchived(event, new Date()),
	unarchive: (event) => setArchived(event, null),
	delete: (event) => {
		const { org, link: found } = requireLink(event, 'editor');
		db.transaction((tx) => {
			announceLinks(org.id, 'link.deleted', [found.id]);
			forgetLinks([found.id]);
			tx.delete(link).where(eq(link.id, found.id)).run();
		});
		redirect(303, `/o/${org.slug}`);
	}
};
