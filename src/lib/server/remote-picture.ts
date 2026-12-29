import { once } from 'node:events';
import type { IncomingMessage } from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { usualAddresses } from '#lib/server/dns.ts';

const MAX_REDIRECTS = 3;
const TIMEOUT = 10_000;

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

/**
 * Downloads what is at an address that someone entered. Only connects to the usual port of public
 * addresses, or people could look around in the server's own network. Returns null when there is
 * more than `maxBytes`, and fails when there is nothing to get.
 */
export async function downloadPicture(url: URL, maxBytes: number): Promise<Buffer | null> {
	const signal = AbortSignal.timeout(TIMEOUT);
	for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
		const response = await open(url, signal);
		const { statusCode = 0, headers } = response;
		if (statusCode >= 300 && statusCode < 400 && headers.location) {
			response.destroy();
			url = new URL(headers.location, url);
			continue;
		}
		if (statusCode !== 200) {
			response.destroy();
			throw new Error(`The site answered with ${statusCode}`);
		}

		const chunks: Buffer[] = [];
		let size = 0;
		// Leaving the loop early also closes the connection.
		for await (const chunk of response as AsyncIterable<Buffer>) {
			size += chunk.length;
			if (size > maxBytes) return null;
			chunks.push(chunk);
		}
		return Buffer.concat(chunks);
	}
	throw new Error('Too many redirects');
}

async function open(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
	if (url.protocol !== 'https:' || url.port) throw new Error('Not a usual address');
	const hostname = url.hostname.replace(/^\[|\]$/g, '');
	const family = isIP(hostname);
	const found = family ? [{ address: hostname, family }] : await usualAddresses(hostname);
	const addresses = found.filter(({ address }) => isPublic(address));
	if (addresses.length === 0) throw new Error('Not a public address');

	const request = https.request(url, {
		agent: false,
		signal,
		headers: { accept: 'image/webp,image/png,image/jpeg,image/gif', 'user-agent': 'bub' },
		// Connects to what was just checked. Another lookup could give another answer.
		lookup: (_, { all }, done) => {
			if (all) done(null, addresses);
			else done(null, addresses[0].address, addresses[0].family);
		}
	});
	request.end();
	const [response] = (await once(request, 'response')) as [IncomingMessage];
	return response;
}
