import { error, fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { organization } from '#lib/server/db/schema.ts';
import { requireUser } from '#lib/server/access.ts';
import { text } from '#lib/server/form.ts';
import { refusalAsFailure } from '#lib/server/refusal.ts';
import { canCreateOrganization } from '#lib/server/settings.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (!canCreateOrganization(requireUser(locals))) {
		error(403, 'Only administrators can create organizations here.');
	}
};

export const actions: Actions = {
	default: async ({ request }) => {
		const name = text(await request.formData(), 'name').trim();
		if (!name) return fail(400, { message: 'Enter a name.' });

		const base =
			name
				.normalize('NFKD')
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, '-')
				.replace(/^-+|-+$/g, '') || 'org';
		const taken = db
			.select({ id: organization.id })
			.from(organization)
			.where(eq(organization.slug, base))
			.get();
		const slug = taken ? `${base}-${crypto.randomUUID().slice(0, 6)}` : base;

		const refused = await refusalAsFailure(
			auth.api.createOrganization({ headers: request.headers, body: { name, slug } })
		);
		if (refused) return refused;
		redirect(303, `/o/${slug}`);
	}
};
