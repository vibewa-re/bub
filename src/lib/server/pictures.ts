import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { picture } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';
import { downloadPicture } from '#lib/server/remote-picture.ts';
import { getSettings } from '#lib/server/settings.ts';
import { completeUrl } from '#lib/web-url.ts';

/** Whose picture it is. */
type Owner = { userId: string } | { organizationId: string };

/** Browsers scale pictures down before they send them, so this is more than enough. */
const MAX_BYTES = 384 * 1024;
/** Nothing scales down what bub downloads itself, so that may be larger. */
const MAX_DOWNLOAD_BYTES = 1024 * 1024;
const MAX_URL_LENGTH = 2048;

const ownedBy = (owner: Owner) =>
	'userId' in owner
		? eq(picture.userId, owner.userId)
		: eq(picture.organizationId, owner.organizationId);

/** The picture someone chose: where browsers get it, and the address bub got it from, if any. */
export function chosenPicture(owner: Owner): { src: string; url: string } | null {
	const found = db
		.select({ id: picture.id, url: picture.url })
		.from(picture)
		.where(ownedBy(owner))
		.get();
	return found ? { src: `/picture/${found.id}`, url: found.url ?? '' } : null;
}

/** Someone's own picture, or else their Gravatar if the instance shows those. */
export const avatarUrl = (userId: string): string | undefined =>
	chosenPicture({ userId })?.src ??
	(getSettings().showGravatars ? `/avatar/${encodeURIComponent(userId)}` : undefined);

export const organizationIcon = (organizationId: string): string | undefined =>
	chosenPicture({ organizationId })?.src;

/** The picture as browsers get it. They keep it, since another picture has another id. */
export const pictureResponse = ({ type, data }: { type: string; data: Buffer }) =>
	new Response(new Uint8Array(data), {
		headers: {
			'content-type': type,
			'cache-control': 'private, max-age=31536000, immutable',
			'x-content-type-options': 'nosniff'
		}
	});

/** Saves what `PictureForm.svelte` sends. Returns why that didn't work, if it didn't. */
export async function savePicture(owner: Owner, data: FormData) {
	const refuse = (pictureMessage: string) => fail(400, { pictureMessage });

	const file = data.get('file');
	if (file instanceof File && file.size > 0) {
		if (file.size > MAX_BYTES) return refuse('Choose a picture of at most 384 KB.');
		const bytes = Buffer.from(await file.arrayBuffer());
		const type = imageType(bytes);
		if (!type) return refuse('Choose a PNG, JPEG, GIF or WebP picture.');
		replacePicture(owner, { url: null, type, data: bytes });
		return;
	}

	const typed = text(data, 'url').trim();
	if (!typed) return refuse('Choose a picture or enter the address of one.');
	const url = URL.parse(completeUrl(typed));
	if (url?.protocol !== 'https:') return refuse('Enter an address that starts with https://.');
	if (url.href.length > MAX_URL_LENGTH) return refuse('Enter a shorter address.');

	let bytes: Buffer | null;
	try {
		bytes = await downloadPicture(url, MAX_DOWNLOAD_BYTES);
	} catch {
		// Doesn't say why, which could tell people about the server's network.
		return refuse("bub couldn't get a picture from that address.");
	}
	if (!bytes) return refuse('That picture is larger than 1 MB. Upload it to have it scaled down.');
	const type = imageType(bytes);
	if (!type) return refuse("That address doesn't lead to a PNG, JPEG, GIF or WebP picture.");
	replacePicture(owner, { url: url.href, type, data: bytes });
}

export function removePicture(owner: Owner): void {
	db.delete(picture).where(ownedBy(owner)).run();
}

/** Always adds a new row, because browsers keep what they got for an id. */
function replacePicture(owner: Owner, content: { url: string | null; type: string; data: Buffer }) {
	db.transaction((tx) => {
		tx.delete(picture).where(ownedBy(owner)).run();
		tx.insert(picture)
			.values({ ...owner, ...content })
			.run();
	});
}

/** Goes by the content, because the type a browser sends can be anything. SVGs can hold scripts. */
function imageType(bytes: Buffer): string | null {
	const starts = (signature: string, at = 0) =>
		bytes.toString('latin1', at, at + signature.length) === signature;
	if (starts('\x89PNG\r\n\x1a\n')) return 'image/png';
	if (starts('\xff\xd8\xff')) return 'image/jpeg';
	if (starts('GIF87a') || starts('GIF89a')) return 'image/gif';
	if (starts('RIFF') && starts('WEBP', 8)) return 'image/webp';
	return null;
}
