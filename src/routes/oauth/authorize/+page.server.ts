import { error, fail, redirect } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { roleOf } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { member, organization } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';
import { allow, answerLocation, readAuthorization } from '#lib/server/oauth/grants.ts';
import type { Actions, PageServerLoad } from './$types';

/** The organizations someone could let an app into, with what they are there. */
const membershipsOf = (userId: string) =>
	db
		.select({
			id: organization.id,
			memberId: member.id,
			name: organization.name,
			slug: organization.slug,
			role: member.role
		})
		.from(member)
		.innerJoin(organization, eq(organization.id, member.organizationId))
		.where(eq(member.userId, userId))
		.orderBy(asc(organization.name))
		.all()
		.map(({ role, ...row }) => ({ ...row, role: roleOf(role) }));

/** The app is somewhere else, and by now it is known to be where the program may send people. */
const external = { external: true };

/** What the app asks for, or the end of the request if that is nothing bub can go along with. */
function requireRequest(url: URL) {
	const read = readAuthorization(url.searchParams);
	if ('message' in read) error(400, read.message);
	return read.request;
}

export const load: PageServerLoad = ({ locals, url, setHeaders }) => {
	if (!locals.user) {
		redirect(303, `/login?next=${encodeURIComponent(url.pathname + url.search)}`);
	}
	// Nobody gets to put this page inside theirs and have people click on what they can't see.
	setHeaders({ 'x-frame-options': 'DENY', 'cache-control': 'no-store' });

	const { client, redirectUri, scopes } = requireRequest(url);
	const target = new URL(redirectUri);
	const memberships = membershipsOf(locals.user.id);
	return {
		app: {
			name: client.name,
			/**
			 * Who registered it, if that is an organization of this person. Anyone can start an
			 * organization and name it and its app as they like, so another one's says nothing.
			 */
			owner: memberships.find(({ id }) => id === client.organizationId)?.name ?? null,
			selfRegistered: client.organizationId === null
		},
		/** Where people end up afterwards, which says more about an app than the name it chose. */
		sendsTo:
			target.protocol === 'https:' || target.protocol === 'http:'
				? target.host
				: `whatever opens ${target.protocol}// links on this device`,
		scopes,
		organizations: memberships.map(({ name, slug, role }) => ({ name, slug, role })),
		email: locals.user.email
	};
};

export const actions: Actions = {
	default: async ({ locals, url, request }) => {
		if (!locals.user) {
			redirect(303, `/login?next=${encodeURIComponent(url.pathname + url.search)}`);
		}
		const asked = requireRequest(url);
		const data = await request.formData();

		if (text(data, 'decision') !== 'allow') {
			redirect(
				303,
				answerLocation(asked, {
					error: 'access_denied',
					error_description: 'The person said no.'
				}),
				external
			);
		}
		const chosen = membershipsOf(locals.user.id).find(
			({ slug }) => slug === text(data, 'organization')
		);
		if (!chosen) return fail(400, { message: 'Choose an organization.' });

		redirect(303, answerLocation(asked, { code: allow(asked, locals.user.id, chosen) }), external);
	}
};
