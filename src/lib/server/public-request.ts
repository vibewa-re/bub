import { once } from 'node:events';
import type { IncomingMessage } from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { usualAddresses } from '#lib/server/dns.ts';

/** Networks that aren't the internet, such as this server itself and what is next to it. */
const internal = new BlockList();
for (const [network, prefix] of [
	['0.0.0.0', 8],
	['10.0.0.0', 8],
	['100.64.0.0', 10],
	['127.0.0.0', 8],
	['169.254.0.0', 16],
	['172.16.0.0', 12],
	['192.0.0.0', 24],
	['192.0.2.0', 24],
	['192.88.99.0', 24],
	['192.168.0.0', 16],
	['198.18.0.0', 15],
	['198.51.100.0', 24],
	['203.0.113.0', 24],
	['224.0.0.0', 3]
] as const) {
	internal.addSubnet(network, prefix, 'ipv4');
}
// Parts of the public IPv6 range that are for documentation or lead to IPv4 addresses.
internal.addSubnet('2001::', 23, 'ipv6');
internal.addSubnet('2001:db8::', 32, 'ipv6');
internal.addSubnet('2002::', 16, 'ipv6');

/** All public IPv6 addresses there are so far. */
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');

const isPublic = (address: string) =>
	isIP(address) === 4
		? !internal.check(address, 'ipv4')
		: publicV6.check(address, 'ipv6') && !internal.check(address, 'ipv6');

/** Whether bub would connect to this address at all, before it knows where the name leads. */
export const isUsualAddress = (url: URL) => url.protocol === 'https:' && !url.port;

/**
 * Sends a request to an address that someone entered, and returns the answer once it starts. Only
 * connects to the usual port of public addresses, or people could look around in the server's own
 * network. Doesn't follow redirects.
 */
export async function requestPublicly(
	url: URL,
	{
		method = 'GET',
		headers,
		body,
		signal
	}: { method?: string; headers: Record<string, string>; body?: string; signal: AbortSignal }
): Promise<IncomingMessage> {
	if (!isUsualAddress(url)) throw new Error('Not a usual address');
	const hostname = url.hostname.replace(/^\[|\]$/g, '');
	const family = isIP(hostname);
	const found = family ? [{ address: hostname, family }] : await usualAddresses(hostname);
	const addresses = found.filter(({ address }) => isPublic(address));
	if (addresses.length === 0) throw new Error('Not a public address');

	const request = https.request(url, {
		method,
		agent: false,
		signal,
		headers: { 'user-agent': 'bub', ...headers },
		// Connects to what was just checked. Another lookup could give another answer.
		lookup: (_, { all }, done) => {
			if (all) done(null, addresses);
			else done(null, addresses[0].address, addresses[0].family);
		}
	});
	// Running out of time during the answer is for whoever reads it, and must not end the process.
	request.on('error', () => {});
	request.end(body);
	const [response] = (await once(request, 'response')) as [IncomingMessage];
	return response;
}
