import { ORIGIN } from '$app/env/private';
import { MCP_PATH } from '#lib/api/keys.ts';
import { requireMember, requireUser, roleOf } from '#lib/server/access.ts';
import { listGrants, listOwnGrants } from '#lib/server/oauth/grants.ts';
import { toolList } from '#lib/server/mcp.ts';
import type { PageServerLoad } from './$types';

/** For every member, because each can connect a program that then does what they can. */
export const load: PageServerLoad = (event) => {
	const org = requireMember(event);
	const { id } = requireUser(event.locals);
	// Admins see what everyone connected, the others what they connected themselves.
	const clients = org.canAdmin
		? listGrants(org.id)
		: listOwnGrants(id, org.id).map((grant) => ({ ...grant, member: null }));
	return {
		address: ORIGIN + MCP_PATH,
		role: roleOf(org.role),
		tools: toolList,
		clients: clients
			.map(({ id, app, member, lastUsedAt }) => ({ id, app, member, lastUsedAt }))
			// The one that was used last comes first, and those that never were come last.
			.sort((a, b) => (b.lastUsedAt?.getTime() ?? 0) - (a.lastUsedAt?.getTime() ?? 0))
	};
};
