import { findZone } from '#lib/server/dns.ts';

/**
 * The domain under which Cloudflare manages the DNS of a hostname, such as `example.com` for
 * `go.example.com`. Null when it is managed elsewhere.
 */
export async function cloudflareZone(hostname: string): Promise<string | null> {
	const zone = await findZone(hostname);
	return zone?.nameservers.every((server) => server.toLowerCase().endsWith('.ns.cloudflare.com'))
		? zone.name
		: null;
}
