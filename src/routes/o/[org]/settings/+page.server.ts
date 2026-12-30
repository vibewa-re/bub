import { fail, redirect } from '@sveltejs/kit';
import { count, eq } from 'drizzle-orm';
import { requireMember } from '#lib/server/access.ts';
import { forgetOrganization } from '#lib/server/click-store.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, link, organization } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';
import { chosenPicture, removePicture, savePicture } from '#lib/server/pictures.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const org = requireMember(event, 'admin');
	const { links } = db
		.select({ links: count() })
		.from(link)
		.innerJoin(domain, eq(domain.id, link.domainId))
		.where(eq(domain.organizationId, org.id))
		.get()!;
	const { showOnPasswordPage } = db
		.select({ showOnPasswordPage: organization.showOnPasswordPage })
		.from(organization)
		.where(eq(organization.id, org.id))
		.get()!;
	return {
		links,
		showOnPasswordPage,
		domains: await db.$count(domain, eq(domain.organizationId, org.id)),
		picture: chosenPicture({ organizationId: org.id })
	};
};

export const actions: Actions = {
	/** The address keeps the first name, so that bookmarks go on working. */
	rename: async (event) => {
		const org = requireMember(event, 'admin');
		const name = text(await event.request.formData(), 'name').trim();
		if (!name) return fail(400, { message: 'Enter a name.' });
		db.update(organization).set({ name }).where(eq(organization.id, org.id)).run();
	},
	picture: async (event) => {
		const org = requireMember(event, 'admin');
		return savePicture({ organizationId: org.id }, await event.request.formData());
	},
	removePicture: (event) => {
		const org = requireMember(event, 'admin');
		removePicture({ organizationId: org.id });
	},
	passwordPage: async (event) => {
		const org = requireMember(event, 'admin');
		const showOnPasswordPage = (await event.request.formData()).has('showOnPasswordPage');
		db.update(organization).set({ showOnPasswordPage }).where(eq(organization.id, org.id)).run();
	},
	/** Everything the organization has goes with it, through the foreign keys. */
	delete: (event) => {
		const org = requireMember(event, 'admin');
		db.transaction((tx) => {
			forgetOrganization(org.id);
			tx.delete(organization).where(eq(organization.id, org.id)).run();
		});
		redirect(303, '/o');
	}
};
