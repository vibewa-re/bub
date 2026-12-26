import { findInvitation } from '#lib/server/invitations.ts';
import { getSettings } from '#lib/server/settings.ts';

/** Says why an address may not sign up, or null when it may. Invited people always may. */
export function signupRefusal(email: string, inviteId: string | null) {
	const { signupMode, signupDomains } = getSettings();
	if (signupMode === 'open') return null;

	const address = email.toLowerCase();
	if (findInvitation(inviteId)?.email === address) return null;
	if (signupMode === 'invite') return 'SIGNUP_NEEDS_INVITATION';

	return signupDomains.includes(domainOf(address)) ? null : 'SIGNUP_DOMAIN_NOT_ALLOWED';
}

/**
 * Says why an account may not move to another address, or null when it may. Someone who belongs
 * here through their email domain has to stay at one, but invited guests never had to be.
 */
export function emailChangeRefusal(from: string, to: string) {
	const { signupMode, signupDomains } = getSettings();
	const isAllowed = (address: string) => signupDomains.includes(domainOf(address));
	return signupMode === 'domains' && isAllowed(from) && !isAllowed(to)
		? 'EMAIL_DOMAIN_NOT_ALLOWED'
		: null;
}

const domainOf = (address: string) => address.slice(address.lastIndexOf('@') + 1);
