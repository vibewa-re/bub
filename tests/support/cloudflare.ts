import { readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export type CloudflareProbe = {
	status: number;
	server?: string;
	body?: string;
};

export type CloudflareState = {
	/** Registered custom hostnames per zone, keyed by zoneId then hostname id. */
	zones: Record<string, Record<string, string>>;
	/** Log of API actions taken, e.g. `POST zone123 go.example` or `DELETE zone123 cf-1`. */
	log: string[];
	/** Simulated responses when bub probes a short domain's `/.well-known/bub`. */
	probes: Record<string, CloudflareProbe>;
	/** Optional error status to return on the next POST /custom_hostnames. */
	failCreate?: { status: number; code?: number; message: string } | null;
};

const VALID_ZONES: Record<string, { token: string; fallbackOrigin: string }> = {
	zone123: { token: 'cf-secret', fallbackOrigin: 'fallback.bub.example' },
	zone456: { token: 'cf-secret-2', fallbackOrigin: 'fallback2.bub.example' }
};

const read = (): CloudflareState =>
	JSON.parse(readFileSync(process.env.TEST_CLOUDFLARE_FILE!, 'utf8')) as CloudflareState;

const write = (state: CloudflareState) =>
	writeFileSync(process.env.TEST_CLOUDFLARE_FILE!, JSON.stringify(state));

const json = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});

function handleApi(url: URL, init?: RequestInit): Response {
	const match = /^\/client\/v4\/zones\/([^/]+)\/custom_hostnames(.*)$/.exec(url.pathname);
	if (!match) {
		return json(404, { success: false, errors: [{ code: 7003, message: 'Zone not found' }] });
	}
	const [, zoneId, rest] = match;
	const expected = VALID_ZONES[zoneId];
	const auth = new Headers(init?.headers).get('authorization');
	if (!expected) {
		return json(404, { success: false, errors: [{ code: 7003, message: 'Zone not found' }] });
	}
	if (auth !== `Bearer ${expected.token}`) {
		return json(403, {
			success: false,
			errors: [{ code: 10000, message: 'Authentication error' }]
		});
	}

	const method = (init?.method ?? 'GET').toUpperCase();

	if (rest === '/fallback_origin' && method === 'GET') {
		return json(200, {
			success: true,
			errors: [],
			result: { origin: expected.fallbackOrigin, status: 'active' }
		});
	}

	const state = read();
	const hostnames = (state.zones[zoneId] ??= {});

	if (rest === '' && method === 'POST') {
		const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
			hostname?: string;
		};
		const hostname = body.hostname ?? '';
		if (state.failCreate) {
			const { status, code = 1000, message } = state.failCreate;
			state.failCreate = null;
			write(state);
			return json(status, { success: false, errors: [{ code, message }] });
		}
		if (Object.values(hostnames).includes(hostname)) {
			return json(409, {
				success: false,
				errors: [{ code: 1406, message: 'Duplicate custom hostname found' }]
			});
		}
		const id = `${zoneId}-cf-${Object.keys(hostnames).length + 1}`;
		hostnames[id] = hostname;
		state.log.push(`POST ${zoneId} ${hostname}`);
		write(state);
		return json(201, { success: true, errors: [], result: { id, hostname } });
	}

	if (rest === '' && method === 'GET') {
		const target = url.searchParams.get('hostname');
		const matches = Object.entries(hostnames)
			.filter(([, name]) => !target || name === target)
			.map(([id, hostname]) => ({ id, hostname }));
		return json(200, { success: true, errors: [], result: matches });
	}

	if (rest.startsWith('/') && method === 'DELETE') {
		const id = decodeURIComponent(rest.slice(1));
		if (!(id in hostnames)) {
			return json(404, { success: false, errors: [{ code: 1436, message: 'Not found' }] });
		}
		delete hostnames[id];
		state.log.push(`DELETE ${zoneId} ${id}`);
		write(state);
		return json(200, { success: true, errors: [], result: { id } });
	}

	return json(404, { success: false, errors: [{ message: 'Not found' }] });
}

const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
	const url = new URL(input instanceof Request ? input.url : input);
	if (url.hostname !== 'api.cloudflare.com') return realFetch(input, init);
	return Promise.resolve(handleApi(url, init));
};

// Local HTTP server that returns simulated Cloudflare error pages for probe tests.
let probePort: number | null = null;
const probeServer = http.createServer((req, res) => {
	const host = (req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
	const probe = read().probes[host];
	if (!probe) {
		res.writeHead(404);
		res.end();
		return;
	}
	res.writeHead(probe.status, {
		server: probe.server ?? 'cloudflare',
		'content-type': 'text/html; charset=utf-8'
	});
	res.end(probe.body ?? '');
});
probeServer.listen(0, '127.0.0.1', () => {
	probePort = (probeServer.address() as AddressInfo).port;
});
probeServer.unref();

const realHttpRequest = http.request;
http.request = function patchedRequest(
	...args: Parameters<typeof http.request>
): ReturnType<typeof http.request> {
	const first = args[0];
	if (first instanceof URL && first.pathname === '/.well-known/bub' && probePort !== null) {
		const probe = read().probes[first.hostname.toLowerCase()];
		if (probe) {
			const redirected = new URL(first.href);
			redirected.port = String(probePort);
			args[0] = redirected;
		}
	}
	return realHttpRequest.apply(http, args);
} as typeof http.request;
