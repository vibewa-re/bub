import dns, { type LookupAddress } from 'node:dns';
import { Resolver } from 'node:dns/promises';
import { readFileSync } from 'node:fs';

/**
 * Loaded into the server under test: answers DNS lookups from a file instead of the internet.
 * It holds TXT records under their name, and lists the domains that lead to this machine.
 */
type Records = { txt: Record<string, string[][] | string>; here: string[] };

const read = () => JSON.parse(readFileSync(process.env.TEST_DNS_FILE!, 'utf8')) as Records;
const failure = (code: string) => Object.assign(new Error(code), { code });

Resolver.prototype.resolveTxt = (name) => {
	const answer = read().txt[name] ?? 'ENOTFOUND';
	return typeof answer === 'string' ? Promise.reject(failure(answer)) : Promise.resolve(answer);
};

type Callback = (error: Error | null, found?: string | LookupAddress[], family?: number) => void;
const lookup = dns.lookup as (name: string, options: dns.LookupOptions, done: Callback) => void;

dns.lookup = ((name: string, options: dns.LookupOptions, done: Callback) => {
	if (!name.endsWith('.example')) return lookup(name, options, done);
	if (!read().here.includes(name)) return done(failure('ENOTFOUND'));
	if (options.all) done(null, [{ address: '127.0.0.1', family: 4 }]);
	else done(null, '127.0.0.1', 4);
}) as typeof dns.lookup;
