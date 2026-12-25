/** The full address of a short link, with the scheme and port of `origin`, the instance itself. */
export function shortUrl(origin: string, hostname: string, path: string): string {
	const url = new URL('/', origin);
	url.hostname = hostname;
	url.pathname = path;
	return url.href;
}
