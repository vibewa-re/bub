import { Resolver } from 'node:dns/promises';
import { readFile } from 'node:fs/promises';

/** Loaded into the server under test: answers TXT lookups from a file instead of the internet. */
Resolver.prototype.resolveTxt = async (name) => {
	const records = JSON.parse(await readFile(process.env.TEST_DNS_FILE!, 'utf8')) as Record<
		string,
		string[][] | string
	>;
	const answer = records[name] ?? 'ENOTFOUND';
	if (typeof answer === 'string') throw Object.assign(new Error(answer), { code: answer });
	return answer;
};
