import { getSettings } from '#lib/server/settings.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ canSignUp: getSettings().signupMode !== 'invite' });
