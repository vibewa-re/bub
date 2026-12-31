import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** Where the API keys were before the settings got pages of their own. */
export const load: PageServerLoad = ({ params, url }) =>
	redirect(308, `/o/${params.org}/settings/api-keys${url.search}`);
