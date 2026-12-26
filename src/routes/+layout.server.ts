import { gravatarUrl } from '#lib/server/gravatar.ts';
import { getSettings } from '#lib/server/settings.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => ({
	signedIn: Boolean(locals.user),
	isAdmin: locals.user?.isAdmin ?? false,
	account: locals.user && {
		name: locals.user.name,
		email: locals.user.email,
		avatar: getSettings().showGravatars ? gravatarUrl(locals.user.email) : undefined
	}
});
