import { findInvitation } from '#lib/server/invitations.ts';
import { getSettings } from '#lib/server/settings.ts';

/** Says why an address may not sign up, or null when it may. Invited people always may. */
export function signupRefusal(email: string, inviteId: string | null) {
	const { signupMode, signupDomains } = getSettings();
	if (signupMode === 'open') return null;

	const address = email.toLowerCase();
	if (findInvitation(inviteId)?.email === address) return null;
	if (signupMode === 'invite') return 'SIGNUP_NEEDS_INVITATION';

	const domain = address.slice(address.lastIndexOf('@') + 1);
	return signupDomains.includes(domain) ? null : 'SIGNUP_DOMAIN_NOT_ALLOWED';
}
