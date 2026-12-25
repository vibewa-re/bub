import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { CLIENT_IP_HEADER, currentAuth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { appHostname, requestHostname, serveShortDomain } from '#lib/server/router.ts';

export const init: ServerInit = () => {
	if (!building) migrate(db, { migrationsFolder: 'drizzle' });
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

	return svelteKitHandler({ event, resolve, auth, building });
};
