import dns, { Resolver } from 'node:dns/promises';

const resolver = new Resolver({ timeout: 3000, tries: 2 });

const orNone = (answer: Promise<string[]>) => answer.catch((): string[] => []);

/** The domain under which a hostname's DNS is managed, and the nameservers that do so. */
export async function findZone(hostname: string) {
	const labels = hostname.split('.');
	// Only the top of a managed domain has nameservers, so look for them on the way up.
	for (let start = 0; start < labels.length - 1; start++) {
		const name = labels.slice(start).join('.');
		// An alias would answer with the nameservers of the domain it points to.
		if ((await orNone(resolver.resolveCname(name))).length > 0) continue;
		const nameservers = await orNone(resolver.resolveNs(name));
		if (nameservers.length > 0) return { name, nameservers };
	}
	return null;
}

/**
 * Looks something up, and asks the hostname's own nameservers when that fails.
 * Resolvers remember for a while that a record was missing, so they would keep denying one
 * that was added right after bub first looked for it.
 */
async function lookUp<T>(
	hostname: string,
	usual: () => Promise<T>,
	direct: (nameservers: Resolver) => Promise<T>
): Promise<T> {
	try {
		return await usual();
	} catch (cause) {
		try {
			const zone = await findZone(hostname);
			const servers = zone?.nameservers.slice(0, 2) ?? [];
			const addresses = await Promise.all(servers.map((name) => orNone(resolver.resolve4(name))));
			if (addresses.flat().length === 0) throw cause;
			const nameservers = new Resolver({ timeout: 2000, tries: 1 });
			nameservers.setServers(addresses.flat());
			return await direct(nameservers);
		} catch {
			throw cause;
		}
	}
}

/** The TXT records at a name below the hostname, or at the hostname itself. */
export const findTexts = (hostname: string, name: string) =>
	lookUp(
		hostname,
		() => resolver.resolveTxt(name),
		(nameservers) => nameservers.resolveTxt(name)
	);

export const findAddresses = (hostname: string) =>
	lookUp(
		hostname,
		() => dns.lookup(hostname, { all: true }),
		async (nameservers) => {
			// Nameservers only know their own domains, so an alias has to be followed here.
			const [alias] = await orNone(nameservers.resolveCname(hostname));
			if (alias) return dns.lookup(alias, { all: true });
			const v4 = await orNone(nameservers.resolve4(hostname));
			if (v4.length > 0) return v4.map((address) => ({ address, family: 4 }));
			const v6 = await nameservers.resolve6(hostname);
			return v6.map((address) => ({ address, family: 6 }));
		}
	);
