import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { ORIGIN } from '$app/env/private';
import { shortUrl } from '#lib/short-url.ts';

export const PROBE_PATH = '/.well-known/bub';
const HEADER = 'x-bub-instance';

/** Tells this server apart from any other bub. */
const instance = randomUUID();

export const answerProbe = () =>
	new Response(null, { headers: { [HEADER]: instance, 'cache-control': 'no-store' } });

/**
 * Whether links on a domain arrive at this server. It opens the address that visitors would
 * use, because comparing IP addresses goes wrong behind proxies.
 */
export async function leadsHere(hostname: string): Promise<boolean> {
	try {
		const response = await fetch(shortUrl(ORIGIN, hostname, PROBE_PATH), {
			method: 'HEAD',
			redirect: 'manual',
			signal: AbortSignal.timeout(5000)
		});
		return response.headers.get(HEADER) === instance;
	} catch {
		return false;
	}
}

/** The DNS record that sends visitors here, or null when bub runs on localhost. */
export function addressRecord(hostname: string) {
	const address = new URL(ORIGIN).hostname.replace(/^\[|\]$/g, '');
	if (address === 'localhost') return null;
	const type = { 0: 'CNAME', 4: 'A', 6: 'AAAA' }[isIP(address)]!;
	return { type, name: hostname, value: address };
}
