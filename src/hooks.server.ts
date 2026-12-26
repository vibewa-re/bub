import type { Handle, ResolveOptions, ServerInit } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { CLIENT_IP_HEADER, currentAuth } from '#lib/server/auth.ts';
import { scheduleClickDeletion } from '#lib/server/click-retention.ts';
import { db } from '#lib/server/db/index.ts';
import { appHostname, requestHostname, serveShortDomain } from '#lib/server/router.ts';

/** Fetches the font along with the page. Its extended Latin half stays on demand. */
const preload: NonNullable<ResolveOptions['preload']> = (file) =>
	file.type === 'font'
		? file.filename.endsWith('gabarito-latin-wght-normal.woff2')
		: file.type === 'js' || file.type === 'css';

export const init: ServerInit = () => {
	if (building) return;
	migrate(db, { migrationsFolder: 'drizzle' });
	scheduleClickDeletion();
};

export const handle: Handle = async ({ event, resolve }) => {
	if (building) return resolve(event);

	const hostname = requestHostname(event.request);
	if (hostname !== appHostname) return serveShortDomain(event, hostname);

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
