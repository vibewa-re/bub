import { Resolver } from 'node:dns/promises';

const resolver = new Resolver({ timeout: 3000, tries: 2 });

/** These names always lead to the visitor's own machine, so there is no owner to ask. */
export const isLocal = (hostname: string) => hostname.endsWith('.localhost');

/**
 * The TXT record that proves a claim to a domain. The id of the claim is enough: it is no
 * secret, but each organization has its own, and only the owner can publish it.
 */
export function ownershipRecord(claim: { id: string; hostname: string }) {
	return { name: `_bub.${claim.hostname}`, value: `bub-verify=${claim.id}` };
}

/** Looks the record up, and returns what is wrong with it, or null when it's there. */
export async function checkOwnership(claim: { id: string; hostname: string }) {
	const { name, value } = ownershipRecord(claim);
	let records: string[][];
	try {
		records = await resolver.resolveTxt(name);
	} catch (cause) {
		const { code } = cause as NodeJS.ErrnoException;
		return code === 'ENOTFOUND' || code === 'ENODATA'
			? `There is no TXT record at ${name} yet. New records can take a while to show up.`
			: `Looking up ${name} failed (${code}). Try again in a moment.`;
	}
	// Long values arrive in pieces.
	if (records.some((pieces) => pieces.join('').trim() === value)) return null;
	return `The TXT record at ${name} has a different value.`;
}
