import { ORIGIN } from '$app/env/private';
import { fail } from '@sveltejs/kit';
import { OAUTH_PATHS } from '#lib/oauth.ts';
import { requireMember, requireUser } from '#lib/server/access.ts';
import { text } from '#lib/server/form.ts';
import { createClient, deleteClient, listClients } from '#lib/server/oauth/clients.ts';
import { listGrants, revokeGrant } from '#lib/server/oauth/grants.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => {
	const org = requireMember(event, 'admin');
	return {
		apps: listClients(org.id),
		grants: listGrants(org.id),
		addresses: {
			authorize: ORIGIN + OAUTH_PATHS.authorize,
			token: ORIGIN + OAUTH_PATHS.token,
			metadata: ORIGIN + OAUTH_PATHS.metadata
		}
	};
};

export const actions: Actions = {
	create: async (event) => {
		const org = requireMember(event, 'admin');
		const data = await event.request.formData();
		const created = createClient(
			{ organizationId: org.id, userId: requireUser(event.locals).id },
			{
				name: text(data, 'name'),
				redirectUris: text(data, 'redirectUris').split(/\s+/).filter(Boolean),
				confidential: text(data, 'kind') !== 'public'
			}
		);
		if ('message' in created) return fail(400, { message: created.message });
		/** The only time the secret leaves the server. */
		return { clientId: created.id, secret: created.secret };
	},
	delete: async (event) => {
		const org = requireMember(event, 'admin');
		deleteClient(org.id, text(await event.request.formData(), 'id'));
	},
	revoke: async (event) => {
		const org = requireMember(event, 'admin');
		revokeGrant(text(await event.request.formData(), 'id'), { organizationId: org.id });
	}
};
