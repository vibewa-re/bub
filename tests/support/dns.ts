import dns, { Resolver } from 'node:dns/promises';
import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';

/**
 * Loaded into the server under test: answers DNS lookups from a file instead of the internet.
 * It holds TXT, CNAME and NS records under their name, and lists the domains that lead here.
 * For names under `outdated`, only nameservers that are asked directly know all that. The usual
 * resolver still has an old address, or null if it remembers that there was nothing.
 */
export type Records = {
	txt: Record<string, string[][] | string>;
	cname: Record<string, string[]>;
	ns: Record<string, string[]>;
	here: string[];
	outdated: Record<string, string | null>;
};

const read = () => JSON.parse(readFileSync(process.env.TEST_DNS_FILE!, 'utf8')) as Records;
const failure = (code: string) => Object.assign(new Error(code), { code });

const NAMESERVER = '192.0.2.53';
const askedDirectly = (resolver: Resolver) => resolver.getServers().includes(NAMESERVER);
const isOutdated = (resolver: Resolver, name: string) =>
	!askedDirectly(resolver) && name in read().outdated;

Resolver.prototype.resolveTxt = function (name) {
	const answer = isOutdated(this, name) ? 'ENOTFOUND' : (read().txt[name] ?? 'ENOTFOUND');
	return typeof answer === 'string' ? Promise.reject(failure(answer)) : Promise.resolve(answer);
};

const listed = (type: 'cname' | 'ns') =>
	function (this: Resolver, name: string) {
		const answer = isOutdated(this, name) ? undefined : read()[type][name];
		return answer ? Promise.resolve(answer) : Promise.reject(failure('ENODATA'));
	};
Resolver.prototype.resolveCname = listed('cname');
Resolver.prototype.resolveNs = listed('ns');

Resolver.prototype.resolve4 = function (this: Resolver, name: string) {
	if (!askedDirectly(this)) return Promise.resolve([NAMESERVER]);
	return read().here.includes(name)
		? Promise.resolve(['127.0.0.1'])
		: Promise.reject(failure('ENODATA'));
} as typeof Resolver.prototype.resolve4;
Resolver.prototype.resolve6 = (() =>
	Promise.reject(failure('ENODATA'))) as typeof Resolver.prototype.resolve6;

dns.lookup = ((name: string) => {
	const { here, outdated } = read();
	const address = name in outdated ? outdated[name] : here.includes(name) ? '127.0.0.1' : null;
	return address
		? Promise.resolve([{ address, family: isIP(address) }])
		: Promise.reject(failure('ENOTFOUND'));
}) as typeof dns.lookup;
