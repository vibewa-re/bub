import type { LookupAddress } from 'node:dns';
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
 * A resolver that asks the hostname's own nameservers. Others remember old answers for a while,
 * also that a record was missing, so they lag behind while someone sets up a domain.
 */
async function nameserversOf(hostname: string): Promise<Resolver> {
	const zone = await findZone(hostname);
	const servers = zone?.nameservers.slice(0, 2) ?? [];
	const addresses = await Promise.all(servers.map((name) => orNone(resolver.resolve4(name))));
	if (addresses.flat().length === 0) throw new Error(`No nameservers found for ${hostname}`);
	const nameservers = new Resolver({ timeout: 2000, tries: 1 });
	nameservers.setServers(addresses.flat());
	return nameservers;
}

/** The TXT records at a name that belongs to the hostname's domain. */
export async function findTexts(hostname: string, name: string): Promise<string[][]> {
	try {
		return await resolver.resolveTxt(name);
	} catch (cause) {
		try {
			return await (await nameserversOf(hostname)).resolveTxt(name);
		} catch {
			throw cause;
		}
	}
}

/** The addresses this server would normally use for a hostname. */
export const usualAddresses = (hostname: string) => dns.lookup(hostname, { all: true });

/** The addresses that the hostname's own nameservers give out right now. */
export async function currentAddresses(hostname: string): Promise<LookupAddress[]> {
	const nameservers = await nameserversOf(hostname);
	// Nameservers only know their own domains, so an alias has to be followed here.
	const [alias] = await orNone(nameservers.resolveCname(hostname));
	if (alias) return usualAddresses(alias);
	const [v4, v6] = await Promise.all([
		orNone(nameservers.resolve4(hostname)),
		orNone(nameservers.resolve6(hostname))
	]);
	return [
		...v4.map((address) => ({ address, family: 4 })),
		...v6.map((address) => ({ address, family: 6 }))
	];
}
