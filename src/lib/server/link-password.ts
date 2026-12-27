import { createHmac, timingSafeEqual } from 'node:crypto';
import { normalizeIP } from '@better-auth/core/utils/ip';
import { verifyPassword } from 'better-auth/crypto';
import { BETTER_AUTH_SECRET, ORIGIN } from '$app/env/private';

type Protected = { id: string; password: string };

/** For how long a browser that knew the password isn't asked again, in seconds. */
const REMEMBERED = 30 * 24 * 60 * 60;

export const unlockCookieName = ({ id }: Protected) => `bub_link_${id}`;

/** Depends on the stored hash, so a new password locks everyone out again. */
const keyTo = ({ id, password }: Protected) =>
	createHmac('sha256', BETTER_AUTH_SECRET).update(`link:${id}:${password}`).digest('base64url');

/** Whether this browser entered the password before. */
export function isUnlocked(link: Protected, cookie: string | undefined): boolean {
	const expected = Buffer.from(keyTo(link));
	const given = Buffer.from(cookie ?? '');
	return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The cookie counts for all paths, because a link can have several. */
export const unlockCookie = (link: Protected) =>
	`${unlockCookieName(link)}=${keyTo(link)}; Max-Age=${REMEMBERED}; Path=/; HttpOnly; SameSite=Lax` +
	(ORIGIN.startsWith('https:') ? '; Secure' : '');

const WINDOW = 60_000;
/** As many as bub allows for its own logins. */
const MAX_ATTEMPTS = 5;
const attempts = new Map<string, { count: number; until: number }>();

/** Counts an attempt before it is checked, so that sending many at once doesn't help. */
function countAttempt(link: Protected, address: string) {
	const now = Date.now();
	for (const [key, { until }] of attempts) {
		// Insertion order is also the order in which they run out.
		if (until > now) break;
		attempts.delete(key);
	}
	const key = `${link.id} ${normalizeIP(address)}`;
	const attempt = attempts.get(key) ?? { count: 0, until: now + WINDOW };
	attempts.set(key, attempt);
	attempt.count++;
	return attempt;
}

export async function tryPassword(
	link: Protected,
	password: string,
	address: string
): Promise<'right' | 'wrong' | 'too many'> {
	const attempt = countAttempt(link, address);
	if (attempt.count > MAX_ATTEMPTS) return 'too many';
	if (!(await verifyPassword({ hash: link.password, password }))) return 'wrong';
	// People who know the password may share an address, and mustn't lock each other out.
	attempt.count--;
	return 'right';
}

const escape = (value: string) =>
	value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

/** Asks for the password. Works without scripts, and posts to the address it was opened at. */
export const passwordPage = (referrer: string, problem = '') => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Password needed</title>
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:1.5rem;font:500 1rem/1.4 system-ui,sans-serif;color:#fff;background:#08080a}
form{display:grid;gap:1.25rem;width:100%;max-width:20rem}
h1{margin:0;font-size:1.25rem;line-height:1.2}
label{display:grid;gap:.4rem}
input,button{width:100%;border-radius:.5rem;font:inherit;color:inherit}
input{border:1px solid #6a6a7c;padding:.75rem .875rem;background:#141418}
button{border:0;padding:.75rem 1.5rem;font-weight:700;background:#1010e8;cursor:pointer}
button:hover{background:#4646ff}
:focus-visible{outline:3px solid #4646ff;outline-offset:3px}
p{margin:0;color:#ffe14d}
</style>
<form method="post">
<h1>This link needs a password</h1>
<label>Password<input type="password" name="password" autocomplete="current-password" required autofocus></label>
${problem && `<p role="alert">${problem}</p>\n`}<input type="hidden" name="referrer" value="${escape(referrer)}">
<button>Open link</button>
</form>
</html>`;
