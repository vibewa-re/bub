import { listOrganizations, requireMember, requireUser } from '#lib/server/access.ts';
import { organizationIcon } from '#lib/server/pictures.ts';
import { canCreateOrganization, getSettings } from '#lib/server/settings.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = (event) => {
	const { id, name, slug, canEdit, canAdmin } = requireMember(event);
	const user = requireUser(event.locals);
	return {
		org: { name, slug, icon: organizationIcon(id), canEdit, canAdmin },
		organizations: listOrganizations(user.email),
		canCreate: canCreateOrganization(user),
		siteIcons: getSettings().siteIcons
	};
};
