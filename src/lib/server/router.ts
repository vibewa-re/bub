import { ORIGIN } from '$app/env/private';
import type { RequestEvent } from '@sveltejs/kit';
import { and, eq, isNotNull } from 'drizzle-orm';
import { isBot } from '#lib/server/bots.ts';
import { db } from '#lib/server/db/index.ts';
import { click, domain, link, linkPath } from '#lib/server/db/schema.ts';
import { trimSlashes } from '#lib/server/links.ts';
import { answerProbe, PROBE_PATH } from '#lib/server/reach.ts';

export const appHostname = new URL(ORIGIN).hostname;

/** Where Caddy asks whether to request a certificate for `?domain=`. See compose.yaml. */
const CERTIFICATE_PATH = '/.well-known/bub/certificate';

/** The Node adapter pins `event.url` to ORIGIN, so only the header tells hosts apart. */
export function requestHostname(request: Request): string {
	return (request.headers.get('host') ?? '').replace(/:\d+$/, '').toLowerCase();
}

export function serveShortDomain(event: RequestEvent, hostname: string): Response {
	if (event.url.pathname === PROBE_PATH) return answerProbe();
	if (event.url.pathname === CERTIFICATE_PATH) {
		const allowed = mayHaveCertificate(event.url.searchParams.get('domain') ?? '');
		return new Response(null, { status: allowed ? 200 : 404 });
	}
	const site = findSite(hostname);
	if (!site) return page(defaultNotFound);

	const path = readPath(event.url.pathname);
	const target =
		path === null
			? undefined
			: db
					.select({ id: link.id, destination: link.destination, indexable: link.indexable })
					.from(linkPath)
					.innerJoin(link, eq(link.id, linkPath.linkId))
					.where(and(eq(linkPath.domainId, site.id), eq(linkPath.path, path)))
					.get();

	if (path === null || !target) {
		if (site.notFoundMode === 'html') return page(site.notFoundHtml);
		if (site.notFoundMode === 'cloak') return page(cloak(site.notFoundUrl));
		return page(defaultNotFound);
	}

	// The browser is only guessing that someone will click. Refused, it asks again if they do,
	// so the click is counted then.
	if (event.request.headers.get('sec-purpose')?.startsWith('prefetch')) {
		return new Response(null, { status: 503, headers: { 'cache-control': 'no-store' } });
	}

	if (event.request.method === 'GET') {
		const userAgent = event.request.headers.get('user-agent');
		db.insert(click)
			.values({
				linkId: target.id,
				path,
				referrer: event.request.headers.get('referer'),
				userAgent,
				bot: isBot(userAgent)
			})
			.run();
	}

	return new Response(null, {
		status: 302,
		headers: {
			location: target.destination,
			'x-robots-tag': target.indexable ? 'all' : 'noindex'
		}
	});
}

function findSite(hostname: string) {
	return db
		.select()
		.from(domain)
		.where(and(eq(domain.hostname, hostname), isNotNull(domain.verifiedAt)))
		.get();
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

function page(html: string): Response {
	return new Response(html, {
		status: 404,
		headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex' }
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
