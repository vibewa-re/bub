import { API_BASE } from './keys.ts';

/** What ShareX opens to add a custom uploader. */
export const SHAREX_EXTENSION = '.sxcu';

/**
 * A config that makes ShareX shorten addresses with a key, as the text of a file. It holds the
 * key itself, so it's made in the browser and the key isn't sent to the server for it.
 */
export function shareXConfig({
	origin,
	key,
	domain,
	folderId,
	tagIds
}: {
	/** Where bub is. */
	origin: string;
	key: string;
	domain: { id: string; hostname: string };
	folderId: string | null;
	tagIds: string[];
}): string {
	const link = {
		domainId: domain.id,
		// ShareX puts the address here, escaped for JSON.
		destination: '{input}',
		...(folderId && { folderId }),
		...(tagIds.length > 0 && { tagIds })
	};
	const config = {
		// Not of bub, but of the ShareX that the syntax is for. It refuses files without one.
		Version: '15.0.0',
		Name: `bub (${domain.hostname})`,
		DestinationType: 'URLShortener',
		RequestMethod: 'POST',
		RequestURL: `${origin}${API_BASE}/links`,
		Headers: { Authorization: `Bearer ${key}` },
		Body: 'JSON',
		Data: JSON.stringify(link),
		URL: '{json:url}',
		ErrorMessage: '{json:error.message}'
	};
	return JSON.stringify(config, null, 2) + '\n';
}
