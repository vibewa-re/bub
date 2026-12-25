import { randomUUID } from 'node:crypto';
import type { LookupAddress } from 'node:dns';
import { once } from 'node:events';
import http, { type IncomingMessage } from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { ORIGIN } from '$app/env/private';
import { currentAddresses, usualAddresses } from '#lib/server/dns.ts';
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
	// The usual addresses can be outdated, or partly missing while a record is new.
	return (
		(await answersAt(hostname, usualAddresses)) || (await answersAt(hostname, currentAddresses))
	);
}

async function answersAt(
	hostname: string,
	find: (hostname: string) => Promise<LookupAddress[]>
): Promise<boolean> {
	try {
		const addresses = await find(hostname);
		if (addresses.length === 0) return false;
		const url = new URL(shortUrl(ORIGIN, hostname, PROBE_PATH));
		const request = (url.protocol === 'https:' ? https : http).request(url, {
			method: 'HEAD',
			agent: false,
			signal: AbortSignal.timeout(5000),
			lookup: (_, { all }, done) => {
				if (all) done(null, addresses);
				else done(null, addresses[0].address, addresses[0].family);
			}
		});
		request.end();
		const [response] = (await once(request, 'response')) as [IncomingMessage];
		response.resume();
		return response.headers[HEADER] === instance;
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
