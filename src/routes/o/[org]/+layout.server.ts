import { listOrganizations, requireMember, requireUser } from '#lib/server/access.ts';
import { canCreateOrganization, getSettings } from '#lib/server/settings.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = (event) => {
	const { name, slug, canEdit, canAdmin } = requireMember(event);
	const user = requireUser(event.locals);
	return {
		org: { name, slug, canEdit, canAdmin },
		organizations: listOrganizations(user.email),
		canCreate: canCreateOrganization(user),
		siteIcons: getSettings().siteIcons
	};
};
