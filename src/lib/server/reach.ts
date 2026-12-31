import { randomUUID } from 'node:crypto';
import type { LookupAddress } from 'node:dns';
import { once } from 'node:events';
import http, { type IncomingMessage } from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { DOMAIN_TARGET, ORIGIN } from '$app/env/private';
import { currentAddresses, usualAddresses } from '#lib/server/dns.ts';
import { shortUrl } from '#lib/short-url.ts';

export const PROBE_PATH = '/.well-known/bub';
const HEADER = 'x-bub-instance';
const MAX_ERROR_BYTES = 8192;

/** What bub saw when opening a short domain to check whether it leads here. */
export type ReachStatus =
	'ok' | 'unreachable' | 'cloudflare-1014' | 'cloudflare-1000' | 'cloudflare-ssl';

/** Tells this server apart from any other bub. */
const instance = randomUUID();

export const answerProbe = () =>
	new Response(null, { headers: { [HEADER]: instance, 'cache-control': 'no-store' } });

/**
 * Whether links on a domain arrive at this server. It opens the address that visitors would
 * use, because comparing IP addresses goes wrong behind proxies.
 */
export async function leadsHere(hostname: string): Promise<ReachStatus> {
	// The usual addresses can be outdated, or partly missing while a record is new.
	const usual = await answersAt(hostname, usualAddresses);
	if (usual === 'ok') return 'ok';
	const current = await answersAt(hostname, currentAddresses);
	if (current === 'ok') return 'ok';
	return current ?? usual ?? 'unreachable';
}

async function answersAt(
	hostname: string,
	find: (hostname: string) => Promise<LookupAddress[]>
): Promise<ReachStatus | null> {
	let addresses: LookupAddress[];
	try {
		addresses = await find(hostname);
	} catch {
		return null;
	}
	if (addresses.length === 0) return null;

	try {
		const url = new URL(shortUrl(ORIGIN, hostname, PROBE_PATH));
		const request = (url.protocol === 'https:' ? https : http).request(url, {
			method: 'GET',
			agent: false,
			signal: AbortSignal.timeout(5000),
			lookup: (_, { all }, done) => {
				if (all) done(null, addresses);
				else done(null, addresses[0].address, addresses[0].family);
			}
		});
		request.end();
		const [response] = (await once(request, 'response')) as [IncomingMessage];
		if (response.headers[HEADER] === instance) {
			response.resume();
			return 'ok';
		}
		return await classifyFailure(response);
	} catch {
		return 'unreachable';
	}
}

async function classifyFailure(response: IncomingMessage): Promise<ReachStatus> {
	const rawServer = response.headers.server;
	const server = (Array.isArray(rawServer) ? rawServer[0] : rawServer)?.toLowerCase();
	const status = response.statusCode ?? 0;
	if (server !== 'cloudflare') {
		response.resume();
		return 'unreachable';
	}
	if (status === 525 || status === 526) {
		response.resume();
		return 'cloudflare-ssl';
	}
	if (status === 403 || status === 409) {
		const body = await readPrefix(response, MAX_ERROR_BYTES);
		if (
			status === 403 &&
			(body.includes('Error 1014') || body.includes('CNAME Cross-User Banned'))
		) {
			return 'cloudflare-1014';
		}
		if (
			status === 409 &&
			(body.includes('Error 1000') || body.includes('DNS points to prohibited IP'))
		) {
			return 'cloudflare-1000';
		}
		return 'unreachable';
	}
	response.resume();
	return 'unreachable';
}

async function readPrefix(response: IncomingMessage, limit: number): Promise<string> {
	const chunks: Buffer[] = [];
	let total = 0;
	try {
		for await (const chunk of response) {
			const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
			chunks.push(buf);
			total += buf.length;
			if (total >= limit) {
				response.destroy();
				break;
			}
		}
	} catch {
		// Destroying the stream early ends iteration with an abort error.
	}
	return Buffer.concat(chunks, Math.min(total, limit)).toString('utf8');
}

/**
 * The DNS record that sends visitors here, or null when bub runs on localhost without an explicit
 * target. `target` overrides `DOMAIN_TARGET` and `ORIGIN` (used by Cloudflare for SaaS).
 */
export function addressRecord(hostname: string, target?: string | null) {
	const address = target ?? DOMAIN_TARGET ?? new URL(ORIGIN).hostname.replace(/^\[|\]$/g, '');
	if (!target && !DOMAIN_TARGET && address === 'localhost') return null;
	const type = { 0: 'CNAME', 4: 'A', 6: 'AAAA' }[isIP(address)]!;
	return { type, name: hostname, value: address };
}
