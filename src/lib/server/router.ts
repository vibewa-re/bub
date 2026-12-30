import { ORIGIN } from '$app/env/private';
import type { RequestEvent } from '@sveltejs/kit';
import { and, eq, isNotNull } from 'drizzle-orm';
import { isOver } from '#lib/link-options.ts';
import { recordClick } from '#lib/server/clicks.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, link, linkPath } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';
import {
	isUnlocked,
	tryPassword,
	unlockCookie,
	unlockCookieName
} from '#lib/server/link-password.ts';
import { linkState, trimSlashes } from '#lib/server/links.ts';
import { answerIcon, passwordPage, shownOrganization } from '#lib/server/password-page.ts';
import { answerProbe, PROBE_PATH } from '#lib/server/reach.ts';

export const appHostname = new URL(ORIGIN).hostname;

/** Where Caddy asks whether to request a certificate for `?domain=`. See compose.yaml. */
const CERTIFICATE_PATH = '/.well-known/bub/certificate';

/** The Node adapter pins `event.url` to ORIGIN, so only the header tells hosts apart. */
export function requestHostname(request: Request): string {
	return (request.headers.get('host') ?? '').replace(/:\d+$/, '').toLowerCase();
}

export async function serveShortDomain(event: RequestEvent, hostname: string): Promise<Response> {
	if (event.url.pathname === PROBE_PATH) return answerProbe();
	if (event.url.pathname === CERTIFICATE_PATH) {
		const allowed = mayHaveCertificate(event.url.searchParams.get('domain') ?? '');
		return new Response(null, { status: allowed ? 200 : 404 });
	}
	const site = findSite(hostname);
	if (!site) return page(defaultNotFound);

	const icon = answerIcon(site.organizationId, event.url.pathname);
	if (icon) return icon;

	const path = readPath(event.url.pathname);
	const target = path === null ? undefined : findLink(site.id, path);
	if (path === null || !target) return notFound(site);

	// The browser is only guessing that someone will click. Refused, it asks again if they do,
	// so the click is counted then.
	if (event.request.headers.get('sec-purpose')?.startsWith('prefetch')) {
		return new Response(null, { status: 503, headers: { 'cache-control': 'no-store' } });
	}

	const closed = answerIfClosed(site, target);
	if (closed) return closed;

	const { password } = target;
	const { method } = event.request;
	// Only the password form is ever sent to a link. Anything else would be a use without a click.
	if (method !== 'GET' && method !== 'HEAD' && !(method === 'POST' && password !== null)) {
		const allow = password === null ? 'GET, HEAD' : 'GET, HEAD, POST';
		return new Response(null, { status: 405, headers: { allow, 'cache-control': 'no-store' } });
	}

	if (password !== null) {
		const link = { id: target.id, password };
		if (method === 'POST') return unlock(event, site, path, link);
		if (!isUnlocked(link, event.cookies.get(unlockCookieName(link)))) {
			const referrer = event.request.headers.get('referer') ?? '';
			return page(passwordPage(shownOrganization(site.organizationId), referrer), 200);
		}
	}

	if (method === 'GET') {
		const query = event.url.searchParams;
		recordClick(target, { ...site, path, query }, event.request.headers, addressOf(event));
	}
	return redirectTo(target);
}

/** Checks the password from the form, and leads on to the destination if it is right. */
async function unlock(
	event: RequestEvent,
	site: Site,
	path: string,
	link: { id: string; password: string }
): Promise<Response> {
	const data = await event.request.formData().catch(() => new FormData());
	// Without the form in between, the browser would have said where the visitor came from.
	const referrer = text(data, 'referrer').slice(0, 2048);

	const outcome = await tryPassword(link, text(data, 'password'), event.getClientAddress());
	const askAgain = (problem: string, status: number) =>
		page(passwordPage(shownOrganization(site.organizationId), referrer, problem), status);
	if (outcome === 'wrong') return askAgain('That password is wrong. Try again.', 403);
	if (outcome === 'too many') {
		return askAgain('Too many attempts. Wait a minute and try again.', 429);
	}

	// Checking takes a moment, in which someone else may have used the link for the last time.
	const target = findLink(site.id, path);
	if (target?.id !== link.id) return notFound(site);
	const closed = answerIfClosed(site, target);
	if (closed) return closed;

	recordClick(
		target,
		{ ...site, path, query: event.url.searchParams },
		event.request.headers,
		addressOf(event),
		referrer || null
	);
	const response = redirectTo(target);
	response.headers.set('set-cookie', unlockCookie(link));
	return response;
}

/** The visitor's address, or null if the proxy doesn't tell, which is no reason to refuse a link. */
function addressOf(event: RequestEvent): string | null {
	try {
		return event.getClientAddress();
	} catch {
		return null;
	}
}

function findLink(domainId: string, path: string) {
	return db
		.select({
			id: link.id,
			destination: link.destination,
			indexable: link.indexable,
			password: link.password,
			maxUses: link.maxUses,
			uses: link.uses,
			startsAt: link.startsAt,
			expiresAt: link.expiresAt,
			expiredUrl: link.expiredUrl,
			archivedAt: link.archivedAt
		})
		.from(linkPath)
		.innerJoin(link, eq(link.id, linkPath.linkId))
		.where(and(eq(linkPath.domainId, domainId), eq(linkPath.path, path)))
		.get();
}

/** What visitors get while a link's options say that it doesn't work, or null when it does. */
function answerIfClosed(site: Site, link: NonNullable<ReturnType<typeof findLink>>) {
	const state = linkState(link);
	if (state === 'active') return null;
	return isOver(state) && link.expiredUrl
		? redirectTo({ destination: link.expiredUrl, indexable: false })
		: notFound(site);
}

function redirectTo({ destination, indexable }: { destination: string; indexable: boolean }) {
	return new Response(null, {
		status: 302,
		headers: {
			location: destination,
			'cache-control': 'no-store',
			'x-robots-tag': indexable ? 'all' : 'noindex'
		}
	});
}

type Site = NonNullable<ReturnType<typeof findSite>>;

function notFound(site: Site): Response {
	if (site.notFoundMode === 'html') return page(site.notFoundHtml);
	if (site.notFoundMode === 'cloak') return page(cloak(site.notFoundUrl));
	return page(defaultNotFound);
}

/** The domain that answers for a hostname. For a mirror, that is the one it mirrors. */
function findSite(hostname: string) {
	const found = db
		.select()
		.from(domain)
		.where(and(eq(domain.hostname, hostname), isNotNull(domain.verifiedAt)))
		.get();
	if (!found?.mirrorOf) return found;
	return db.select().from(domain).where(eq(domain.id, found.mirrorOf)).get();
}

/** Keeps strangers from pointing domains here just to use up the server's certificate quota. */
function mayHaveCertificate(hostname: string): boolean {
	return hostname === appHostname || findSite(hostname) !== undefined;
}

function readPath(pathname: string): string | null {
	try {
		return trimSlashes(decodeURIComponent(pathname));
	} catch {
		return null;
	}
}

function page(html: string, status = 404): Response {
	return new Response(html, {
		status,
		headers: {
			'content-type': 'text/html; charset=utf-8',
			// A link may start working at this address any moment.
			'cache-control': 'no-store',
			'x-robots-tag': 'noindex'
		}
	});
}

const defaultNotFound = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Link not found</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:500 1.5rem system-ui,sans-serif;color:#fff;background:#08080a}</style>
<p>There is no link here.</p>
</html>`;

/** Shows another page while the address bar keeps the short domain. */
function cloak(url: string): string {
	const src = url.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
	return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Link not found</title>
<style>body{margin:0}iframe{display:block;width:100%;height:100vh;height:100dvh;border:0}</style>
<iframe src="${src}" title="Link not found"></iframe>
</html>`;
}
