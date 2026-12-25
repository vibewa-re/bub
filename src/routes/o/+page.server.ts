import { listOrganizations, requireUser } from '#lib/server/access.ts';
import { canCreateOrganization } from '#lib/server/settings.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const user = requireUser(locals);
	return { organizations: listOrganizations(user.email), canCreate: canCreateOrganization(user) };
};
