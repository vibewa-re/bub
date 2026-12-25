import { requireMember } from '#lib/server/access.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = (event) => {
	const { name, slug, canEdit, canAdmin } = requireMember(event);
	return { org: { name, slug, canEdit, canAdmin } };
};
