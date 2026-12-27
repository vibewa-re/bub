import { createHash } from 'node:crypto';
import { getSettings } from '#lib/server/settings.ts';

type Picture = { type: string; bytes: ArrayBuffer };

const HOUR = 60 * 60 * 1000;
const MAX_PICTURES = 500;
const MAX_BYTES = 256 * 1024;

/** Pictures by hash, or null for people without one. Kept as promises, to ask only once at a time. */
const pictures = new Map<string, { picture: Promise<Picture | null>; until: number }>();

/** Where bub serves someone's picture, or undefined while the instance doesn't show any. */
export const avatarUrl = (userId: string): string | undefined =>
	getSettings().showGravatars ? `/avatar/${encodeURIComponent(userId)}` : undefined;

/** Someone's Gravatar. bub asks for it itself, so that browsers never see the hash of an address. */
export function getGravatar(email: string): Promise<Picture | null> {
	const hash = createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
	const now = Date.now();
	const known = pictures.get(hash);
	if (known && known.until > now) return known.picture;

	const picture = fetchPicture(hash).catch(() => {
		// Gravatar can't be reached, which says nothing about whether there is a picture.
		pictures.delete(hash);
		return null;
	});
	// Added anew, so that the first ones are always the oldest.
	pictures.delete(hash);
	pictures.set(hash, { picture, until: now + HOUR });
	if (pictures.size > MAX_PICTURES) pictures.delete(pictures.keys().next().value!);
	return picture;
}

async function fetchPicture(hash: string): Promise<Picture | null> {
	const response = await fetch(`https://gravatar.com/avatar/${hash}?s=128&d=404`, {
		redirect: 'error',
		signal: AbortSignal.timeout(5000)
	});
	if (response.status === 404) return null;
	if (!response.ok) throw new Error(`Gravatar answered with ${response.status}`);

	const type = response.headers.get('content-type') ?? '';
	const bytes = await response.arrayBuffer();
	return /^image\/(png|jpeg|gif|webp)$/.test(type) && bytes.byteLength <= MAX_BYTES
		? { type, bytes }
		: null;
}
