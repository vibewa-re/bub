import dns, { Resolver } from 'node:dns/promises';
import { readFileSync } from 'node:fs';

/**
 * Loaded into the server under test: answers DNS lookups from a file instead of the internet.
 * It holds TXT, CNAME and NS records under their name, and lists the domains that lead here.
 * Names under `forgotten` are only known to nameservers that are asked directly, as if the
 * usual resolver remembered them from before they existed.
 */
export type Records = {
	txt: Record<string, string[][] | string>;
	cname: Record<string, string[]>;
	ns: Record<string, string[]>;
	here: string[];
	forgotten: string[];
};

const read = () => JSON.parse(readFileSync(process.env.TEST_DNS_FILE!, 'utf8')) as Records;
const failure = (code: string) => Object.assign(new Error(code), { code });

const NAMESERVER = '192.0.2.53';
const askedDirectly = (resolver: Resolver) => resolver.getServers().includes(NAMESERVER);
const forgets = (resolver: Resolver, name: string) =>
	!askedDirectly(resolver) && read().forgotten.includes(name);

Resolver.prototype.resolveTxt = function (name) {
	const answer = forgets(this, name) ? 'ENOTFOUND' : (read().txt[name] ?? 'ENOTFOUND');
	return typeof answer === 'string' ? Promise.reject(failure(answer)) : Promise.resolve(answer);
};

const listed = (type: 'cname' | 'ns') =>
	function (this: Resolver, name: string) {
		const answer = forgets(this, name) ? undefined : read()[type][name];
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
	const { here, forgotten } = read();
	return here.includes(name) && !forgotten.includes(name)
		? Promise.resolve([{ address: '127.0.0.1', family: 4 }])
		: Promise.reject(failure('ENOTFOUND'));
}) as typeof dns.lookup;
