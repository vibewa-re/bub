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
