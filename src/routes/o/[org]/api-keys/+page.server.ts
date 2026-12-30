import { fail } from '@sveltejs/kit';
import { API_BASE } from '#lib/api/keys.ts';
import { requireMember, requireUser } from '#lib/server/access.ts';
import { createKey, listKeys, readScopes, revokeKey } from '#lib/server/api-keys.ts';
import { text } from '#lib/server/form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => {
	const org = requireMember(event, 'admin');
	return { keys: listKeys(org.id), description: `${API_BASE}/openapi.json` };
};

export const actions: Actions = {
	create: async (event) => {
		const org = requireMember(event, 'admin');
		const data = await event.request.formData();
		const created = createKey(org.id, requireUser(event.locals).id, {
			name: text(data, 'name'),
			scopes: readScopes(data)
		});
		if ('message' in created) return fail(400, { message: created.message });
		/** The only time the key leaves the server. */
		return { key: created.key };
	},
	revoke: async (event) => {
		const org = requireMember(event, 'admin');
		revokeKey(org.id, text(await event.request.formData(), 'id'));
	}
};
