import type { Handle, ResolveOptions, ServerInit } from '@sveltejs/kit/hooks';
import { building, dev } from '$app/env';
import { ORIGIN } from '$app/env/private';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { API_BASE, MCP_PATH } from '#lib/api/keys.ts';
import { OAUTH_PATHS } from '#lib/oauth.ts';
import { serveMetadata } from '#lib/server/oauth/endpoints.ts';
import { CLIENT_IP_HEADER, currentAuth } from '#lib/server/auth.ts';
import { scheduleClickDeletion } from '#lib/server/click-retention.ts';
import { startClickStore } from '#lib/server/click-store.ts';
import { startLocations } from '#lib/server/locations.ts';
import { db } from '#lib/server/db/index.ts';
import { appHostname, requestHostname, serveShortDomain } from '#lib/server/router.ts';
import { startWebhooks } from '#lib/server/webhooks/deliver.ts';

/** Fetches the main font along with the page. Its extended Latin half and the monospace font stay on demand. */
const preload: NonNullable<ResolveOptions['preload']> = (file) =>
	file.type === 'font'
		? file.filename.endsWith('gabarito-latin-wght-normal.woff2')
		: file.type === 'js' || file.type === 'css';

export const init: ServerInit = async () => {
	if (building) return;
	migrate(db, { migrationsFolder: 'drizzle' });
	await startClickStore();
	scheduleClickDeletion();
	startLocations();
	startWebhooks();
};

/**
 * Whether another site may have sent this form with the visitor's cookies. JSON is safe, because
 * browsers don't send that to other sites without asking them first. Replaces SvelteKit's own check, which can't
 * tell bub's domain from the short ones.
 */
function isForgeable({ method, headers }: Request): boolean {
	if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
	if (headers.get('origin') === ORIGIN) return false;
	const type = headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
	return type !== 'application/json';
}

/** What programs ask without anyone looking, which goes by keys and tokens like the API. */
const programPaths: string[] = [
	MCP_PATH,
	OAUTH_PATHS.token,
	OAUTH_PATHS.register,
	OAUTH_PATHS.revoke
];

export const handle: Handle = async ({ event, resolve }) => {
	if (building) return resolve(event);

	const hostname = requestHostname(event.request);
	if (hostname !== appHostname) return serveShortDomain(event, hostname);

	// The API goes by the key in each request and never by cookies, so there is nothing to forge
	// and no session to look up. The same goes for MCP and for what programs ask the OAuth server.
	if (event.url.pathname.startsWith(`${API_BASE}/`) || programPaths.includes(event.url.pathname)) {
		return resolve(event);
	}
	const metadata = serveMetadata(event.request);
	if (metadata) return metadata;

	if (!dev && isForgeable(event.request)) {
		return new Response('Cross-site form submissions are forbidden', { status: 403 });
	}

	event.request.headers.set(CLIENT_IP_HEADER, event.getClientAddress());

	const auth = currentAuth();
	const session = await auth.api.getSession({ headers: event.request.headers });
	if (session) {
		event.locals.session = session.session;
		event.locals.user = session.user;
	}

	return svelteKitHandler({
		event,
		resolve: (event) => resolve(event, { preload }),
		auth,
		building
	});
};
