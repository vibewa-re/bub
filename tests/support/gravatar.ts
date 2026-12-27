import { createHash } from 'node:crypto';

/** Loaded into the server under test: stands in for Gravatar, which only knows these people. */
const answers: Record<string, () => Response> = {
	'pictured@example.com': () =>
		new Response('a picture', { headers: { 'content-type': 'image/png' } }),
	'odd@example.com': () => new Response('<script>', { headers: { 'content-type': 'text/html' } }),
	'unlucky@example.com': () => new Response(null, { status: 500 })
};
const byHash = new Map(
	Object.entries(answers).map(([email, answer]) => [
		createHash('sha256').update(email).digest('hex'),
		answer
	])
);

const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
	const url = new URL(input instanceof Request ? input.url : input);
	if (url.hostname !== 'gravatar.com') return realFetch(input, init);
	const answer = byHash.get(url.pathname.replace('/avatar/', ''));
	return Promise.resolve(answer?.() ?? new Response(null, { status: 404 }));
};
