import { fail, redirect } from '@sveltejs/kit';
import { and, count, eq, isNotNull, ne } from 'drizzle-orm';
import { requireMember } from '#lib/server/access.ts';
import { forgetOrganization } from '#lib/server/click-store.ts';
import { removeCustomHostnames } from '#lib/server/cloudflare-saas.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, link, organization } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';
import { chosenPicture, removePicture, savePicture } from '#lib/server/pictures.ts';
import { isSlug, MAX_SLUG_LENGTH } from '#lib/slug.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const org = requireMember(event, 'admin');
	const { links } = db
		.select({ links: count() })
		.from(link)
		.innerJoin(domain, eq(domain.id, link.domainId))
		.where(eq(domain.organizationId, org.id))
		.get()!;
	const { showBranding } = db
		.select({ showBranding: organization.showBranding })
		.from(organization)
		.where(eq(organization.id, org.id))
		.get()!;
	return {
		links,
		showBranding,
		domains: await db.$count(domain, eq(domain.organizationId, org.id)),
		picture: chosenPicture({ organizationId: org.id })
	};
};

export const actions: Actions = {
	/** The slug stays, so that bookmarks go on working. It has an action of its own. */
	rename: async (event) => {
		const org = requireMember(event, 'admin');
		const name = text(await event.request.formData(), 'name').trim();
		if (!name) return fail(400, { message: 'Enter a name.' });
		db.update(organization).set({ name }).where(eq(organization.id, org.id)).run();
	},
	slug: async (event) => {
		const org = requireMember(event, 'admin');
		const refuse = (slugMessage: string) => fail(400, { slugMessage });
		const slug = text(await event.request.formData(), 'slug')
			.trim()
			.toLowerCase();
		if (!isSlug(slug)) {
			return refuse(
				`Use up to ${MAX_SLUG_LENGTH} letters from a to z and digits, with single hyphens between them.`
			);
		}
		const taken = db
			.select({ id: organization.id })
			.from(organization)
			.where(and(eq(organization.slug, slug), ne(organization.id, org.id)))
			.get();
		if (taken) return refuse('Another organization has that slug.');
		db.update(organization).set({ slug }).where(eq(organization.id, org.id)).run();
		redirect(303, `/o/${slug}/settings`);
	},
	picture: async (event) => {
		const org = requireMember(event, 'admin');
		return savePicture({ organizationId: org.id }, await event.request.formData());
	},
	removePicture: (event) => {
		const org = requireMember(event, 'admin');
		removePicture({ organizationId: org.id });
	},
	customization: async (event) => {
		const org = requireMember(event, 'admin');
		const showBranding = (await event.request.formData()).has('showBranding');
		db.update(organization).set({ showBranding }).where(eq(organization.id, org.id)).run();
	},
	/** Everything the organization has goes with it, through the foreign keys. */
	delete: async (event) => {
		const org = requireMember(event, 'admin');
		const cloudflareIds = db.transaction((tx) => {
			const ids = tx
				.select({ id: domain.cloudflareHostnameId })
				.from(domain)
				.where(and(eq(domain.organizationId, org.id), isNotNull(domain.cloudflareHostnameId)))
				.all()
				.map(({ id }) => id!);
			forgetOrganization(org.id);
			tx.delete(organization).where(eq(organization.id, org.id)).run();
			return ids;
		});
		await removeCustomHostnames(cloudflareIds);
		redirect(303, '/o');
	}
};
