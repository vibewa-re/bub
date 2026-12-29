import http, { type RequestOptions } from 'node:http';
import https from 'node:https';

/**
 * Loaded into the server under test: sends requests for `*.test` sites to a server of the test
 * instead, without HTTPS. If bub ever asked for one it must not, that server would know. So would
 * it for IP addresses.
 */
const target = process.env.TEST_PICTURES;
if (target) {
	https.request = ((url: URL, options: RequestOptions) =>
		http.request(new URL(url.pathname, target), {
			...options,
			lookup: undefined
		})) as typeof https.request;
}
