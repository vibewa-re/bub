import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => ({
	signedIn: Boolean(locals.user),
	isAdmin: locals.user?.isAdmin ?? false
});
