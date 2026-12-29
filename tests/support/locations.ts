import { appendFileSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';

/**
 * Loaded into the server under test: stands in for DB-IP and MaxMind, with a small database that
 * MaxMind made for tests: https://github.com/maxmind/MaxMind-DB (MIT or Apache 2.0). DB-IP only
 * has one for this month if TEST_NEW_LOCATIONS is set, and MaxMind only knows the account 42 with the key "right".
 */
const database = readFileSync(new URL('GeoIP2-City-Test.mmdb', import.meta.url));

function dbip(month: string) {
	const renamed = Buffer.from(database);
	renamed.write('DBIP-City-X', renamed.lastIndexOf('GeoIP2-City'));
	// After the name come two bytes about the type and size of the number.
	const built = renamed.lastIndexOf('build_epoch') + 'build_epoch'.length + 2;
	renamed.writeUInt32BE(Date.parse(`${month}-01`) / 1000, built);
	return gzipSync(process.env.TEST_BROKEN_LOCATIONS ? renamed.subarray(0, 9000) : renamed);
}

/** An archive with other files around the database, and as much at its end as takes many reads. */
function maxmind() {
	const entry = (name: string, content: Buffer) => {
		const header = Buffer.alloc(512);
		header.write(name);
		header.write(content.length.toString(8).padStart(11, '0'), 124);
		return [header, content, Buffer.alloc((512 - (content.length % 512)) % 512)];
	};
	const files = [
		...entry('GeoLite2-City_20261201/LICENSE.txt', Buffer.from('Some terms')),
		...entry('GeoLite2-City_20261201/GeoLite2-City.mmdb', database),
		...entry('GeoLite2-City_20261201/README.txt', randomBytes(3_000_000))
	];
	return gzipSync(Buffer.concat([...files, Buffer.alloc(1024)]));
}

function answer(url: URL, authorization: string | null): Response {
	if (url.hostname === 'download.db-ip.com') {
		const month = /\d{4}-\d\d/.exec(url.pathname)![0];
		if (process.env.TEST_LOCATIONS_LOG) {
			appendFileSync(process.env.TEST_LOCATIONS_LOG, `${month}\n`);
		}
		const isNew = month === new Date().toISOString().slice(0, 7);
		return isNew && !process.env.TEST_NEW_LOCATIONS
			? new Response(null, { status: 404 })
			: new Response(dbip(month));
	}
	return authorization === `Basic ${btoa('42:right')}`
		? new Response(maxmind())
		: new Response(null, { status: 401 });
}

const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
	const url = new URL(input instanceof Request ? input.url : input);
	if (!['download.db-ip.com', 'download.maxmind.com'].includes(url.hostname)) {
		return realFetch(input, init);
	}
	return Promise.resolve(answer(url, new Headers(init?.headers).get('authorization')));
};
