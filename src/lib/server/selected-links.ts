import { fail, type RequestEvent } from '@sveltejs/kit';
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { NO_FOLDER } from '#lib/labels.ts';
import { MAX_AT_ONCE } from '#lib/link-options.ts';
import { requireMember } from '#lib/server/access.ts';
import { forgetLinks } from '#lib/server/click-store.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, folder, link, linkTag, tag } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';
import { announceLinks } from '#lib/server/webhooks/announce.ts';

const idsIn = (data: FormData, name: string) => [
	...new Set(
		text(data, name)
			.split(',')
			.filter((id) => id !== '')
	)
];

type Selection = { organizationId: string; data: FormData; linkIds: string[] };

/**
 * Makes a form action that changes the links in the field `links`, leaving out those that are gone
 * or belong to someone else.
 */
const changing =
	<Result>(change: (selection: Selection) => Result) =>
	async (event: RequestEvent<{ org: string }>) => {
		const org = requireMember(event, 'editor');
		const data = await event.request.formData();
		const wanted = idsIn(data, 'links');
		if (wanted.length > MAX_AT_ONCE) {
			return fail(400, { message: `Change at most ${MAX_AT_ONCE} links at once.` });
		}
		const linkIds = db
			.select({ id: link.id })
			.from(link)
			.innerJoin(domain, eq(domain.id, link.domainId))
			.where(and(inArray(link.id, wanted), eq(domain.organizationId, org.id)))
			.all()
			.map(({ id }) => id);
		return change({ organizationId: org.id, data, linkIds });
	};

/** Archives or unarchives the links, leaving alone those that are that way already. */
function setArchived({ organizationId, linkIds }: Selection, archivedAt: Date | null) {
	const others = archivedAt ? isNull(link.archivedAt) : isNotNull(link.archivedAt);
	db.transaction((tx) => {
		const changed = tx
			.update(link)
			.set({ archivedAt })
			.where(and(inArray(link.id, linkIds), others))
			.returning({ id: link.id })
			.all();
		announceLinks(
			organizationId,
			'link.updated',
			changed.map(({ id }) => id)
		);
	});
}

/** Form actions that change several links at once, whose ids are in the field `links`. */
export const selectionActions = {
	move: changing(({ organizationId, data, linkIds }) => {
		const chosen = text(data, 'folder');
		const folderId = chosen === NO_FOLDER ? null : chosen;
		if (folderId !== null) {
			const found = db
				.select({ id: folder.id })
				.from(folder)
				.where(and(eq(folder.id, folderId), eq(folder.organizationId, organizationId)))
				.get();
			if (!found) {
				return fail(400, { message: "This folder doesn't exist anymore. Choose another one." });
			}
		}
		db.transaction((tx) => {
			tx.update(link).set({ folderId }).where(inArray(link.id, linkIds)).run();
			announceLinks(organizationId, 'link.updated', linkIds);
		});
	}),
	/** Puts on the tags in `add` and takes off those in `remove`. The links keep their others. */
	tag: changing(({ organizationId, data, linkIds }) => {
		const added = idsIn(data, 'add');
		const removed = idsIn(data, 'remove');
		const found = db
			.select({ id: tag.id })
			.from(tag)
			.where(and(inArray(tag.id, added), eq(tag.organizationId, organizationId)))
			.all();
		if (found.length < added.length) {
			return fail(400, {
				message: "One of the tags doesn't exist anymore. Reload the page and try again."
			});
		}
		if (linkIds.length === 0) return;
		db.transaction((tx) => {
			tx.delete(linkTag)
				.where(and(inArray(linkTag.linkId, linkIds), inArray(linkTag.tagId, removed)))
				.run();
			for (const tagId of added) {
				tx.insert(linkTag)
					.values(linkIds.map((linkId) => ({ linkId, tagId })))
					.onConflictDoNothing()
					.run();
			}
			announceLinks(organizationId, 'link.updated', linkIds);
		});
	}),
	// Those that are archived already keep the moment they were.
	archive: changing((selection) => setArchived(selection, new Date())),
	unarchive: changing((selection) => setArchived(selection, null)),
	delete: changing(({ organizationId, linkIds }) => {
		db.transaction((tx) => {
			announceLinks(organizationId, 'link.deleted', linkIds);
			forgetLinks(linkIds);
			tx.delete(link).where(inArray(link.id, linkIds)).run();
		});
	})
};
