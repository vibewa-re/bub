import { Resolver } from 'node:dns/promises';

const resolver = new Resolver({ timeout: 3000, tries: 2 });

/**
 * The domain under which Cloudflare manages the DNS of a hostname, such as `example.com` for
 * `go.example.com`. Null when it is managed elsewhere.
 */
export async function cloudflareZone(hostname: string): Promise<string | null> {
	const labels = hostname.split('.');
	// Only the top of a managed domain has nameservers, so look for them on the way up.
	for (let start = 0; start < labels.length - 1; start++) {
		const name = labels.slice(start).join('.');
		// An alias would answer with the nameservers of the domain it points to.
		if ((await lookUp(resolver.resolveCname(name))).length > 0) continue;
		const nameservers = await lookUp(resolver.resolveNs(name));
		if (nameservers.length > 0) {
			return nameservers.every((server) => server.toLowerCase().endsWith('.ns.cloudflare.com'))
				? name
				: null;
		}
	}
	return null;
}

const lookUp = (answer: Promise<string[]>) => answer.catch((): string[] => []);
