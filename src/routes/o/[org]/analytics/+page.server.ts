import { requireMember } from '#lib/server/access.ts';
import { analyticsOf, linkNames } from '#lib/server/analytics.ts';
import { listDomains } from '#lib/server/domains.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const org = requireMember(event);
	return {
		analytics: await analyticsOf(org.id, event.url.searchParams),
		links: linkNames(org.id),
		domains: listDomains(org.id)
	};
};
