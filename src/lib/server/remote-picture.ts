import { requestPublicly } from '#lib/server/public-request.ts';

const MAX_REDIRECTS = 3;
const TIMEOUT = 10_000;

/**
 * Downloads what is at an address that someone entered. Only connects to the usual port of public
 * addresses, or people could look around in the server's own network. Returns null when there is
 * more than `maxBytes`, and fails when there is nothing to get.
 */
export async function downloadPicture(url: URL, maxBytes: number): Promise<Buffer | null> {
	const signal = AbortSignal.timeout(TIMEOUT);
	for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
		const response = await requestPublicly(url, {
			signal,
			headers: { accept: 'image/webp,image/png,image/jpeg,image/gif' }
		});
		const { statusCode = 0, headers } = response;
		if (statusCode >= 300 && statusCode < 400 && headers.location) {
			response.destroy();
			url = new URL(headers.location, url);
			continue;
		}
		if (statusCode !== 200) {
			response.destroy();
			throw new Error(`The site answered with ${statusCode}`);
		}

		const chunks: Buffer[] = [];
		let size = 0;
		// Leaving the loop early also closes the connection.
		for await (const chunk of response as AsyncIterable<Buffer>) {
			size += chunk.length;
			if (size > maxBytes) return null;
			chunks.push(chunk);
		}
		return Buffer.concat(chunks);
	}
	throw new Error('Too many redirects');
}
