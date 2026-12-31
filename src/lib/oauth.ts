/** Where bub answers as an OAuth authorization server. Its metadata tells programs the same. */
export const OAUTH_PATHS = {
	authorize: '/oauth/authorize',
	token: '/oauth/token',
	register: '/oauth/register',
	revoke: '/oauth/revoke',
	metadata: '/.well-known/oauth-authorization-server',
	resource: '/.well-known/oauth-protected-resource'
} as const;

export const MAX_APP_NAME_LENGTH = 50;
export const MAX_REDIRECT_URIS = 10;

/** Whether an address is on the machine that opens it, where programs listen on any port. */
function isLoopback({ hostname }: URL) {
	return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

/**
 * What is wrong with an address to send people back to, or null. Websites need HTTPS. Programs
 * on the same machine may use HTTP on it, or a scheme of their own such as `cursor://`.
 */
export function redirectProblem(value: string): string | null {
	const url = URL.parse(value);
	if (!url || value.length > 2000) return 'is no valid address';
	if (url.hash || value.endsWith('#')) return 'must not have a fragment';
	if (url.protocol === 'https:') return null;
	if (url.protocol === 'http:') {
		return isLoopback(url) ? null : 'needs HTTPS unless it is on localhost';
	}
	// Schemes that run something or open what is on the machine, and not a program's own page.
	const dangerous =
		/^(javascript|data|vbscript|file|blob|about|ftp|view-source|intent|chrome|edge|search-ms|ms-[\w.-]+):$/;
	return dangerous.test(url.protocol) ? 'uses a scheme that is not allowed' : null;
}

/**
 * Whether a program may send people back to `asked`, going by what it registered. Addresses
 * have to be the same, except for the port on the same machine, which programs pick as they start.
 */
export function isRegisteredRedirect(registered: readonly string[], asked: string): boolean {
	if (registered.includes(asked)) return true;
	const url = URL.parse(asked);
	if (!url || url.protocol !== 'http:' || !isLoopback(url)) return false;
	url.port = '';
	return registered.some((known) => {
		const other = URL.parse(known);
		if (!other || other.protocol !== 'http:' || !isLoopback(other)) return false;
		other.port = '';
		return other.href === url.href;
	});
}
