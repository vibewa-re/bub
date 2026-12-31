import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { request, type IncomingHttpHeaders, type IncomingMessage } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DuckDBInstance } from '@duckdb/node-api';
import Database from 'better-sqlite3';
import { expect } from 'vitest';
import type { CloudflareProbe, CloudflareState } from './cloudflare.ts';
import type { Records } from './dns.ts';
import { productionEnvironment } from './environment.ts';

export const PASSWORD = 'correct-horse-battery';

const ADDRESS_HEADER = 'x-test-address';

const BROWSER =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';

const randomAddress = () => `10.${[...randomBytes(3)].join('.')}`;

export type Reply = { status: number; location: string | null; body: string };

/** A browser without JavaScript: it keeps cookies and submits forms. */
export class Visitor {
	readonly #origin: string;
	readonly #address: string | undefined;
	readonly #cookies = new Map<string, string>();

	/** Without an `address`, every request comes from a new one, so rate limits stay out of the way. */
	constructor(origin: string, address?: string) {
		this.#origin = origin;
		this.#address = address;
	}

	get(target: string): Promise<Reply> {
		return this.#request(target, {});
	}

	submit(
		target: string,
		fields: Record<string, string> | URLSearchParams | FormData = {},
		headers: Record<string, string> = {}
	): Promise<Reply> {
		return this.#request(target, {
			method: 'POST',
			headers: { origin: this.#origin, ...headers },
			body: fields instanceof FormData ? fields : new URLSearchParams(fields)
		});
	}

	/** Calls Better Auth directly, the way someone going around the pages would. */
	api(
		endpoint: string,
		body: Record<string, unknown>,
		headers: Record<string, string> = {}
	): Promise<Reply> {
		return this.#request(`/api/auth${endpoint}`, {
			method: 'POST',
			headers: { origin: this.#origin, 'content-type': 'application/json', ...headers },
			body: JSON.stringify(body)
		});
	}

	async isSignedIn(): Promise<boolean> {
		return (await this.get('/o')).status === 200;
	}

	async #request(
		target: string,
		init: {
			method?: string;
			headers?: Record<string, string>;
			body?: string | URLSearchParams | FormData;
		}
	): Promise<Reply> {
		const response = await fetch(new URL(target, this.#origin), {
			...init,
			redirect: 'manual',
			headers: {
				accept: 'text/html',
				[ADDRESS_HEADER]: this.#address ?? randomAddress(),
				cookie: [...this.#cookies].map(([name, value]) => `${name}=${value}`).join('; '),
				...init.headers
			}
		});
		for (const cookie of response.headers.getSetCookie()) {
			const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
			if (value) this.#cookies.set(name, value);
			else this.#cookies.delete(name);
		}
		return {
			status: response.status,
			location: response.headers.get('location'),
			body: await response.text()
		};
	}
}

export type Instance = Awaited<ReturnType<typeof startInstance>>;

/** Runs the production build with a database of its own. */
export async function startInstance(overrides: Record<string, string> = {}) {
	const directory = await mkdtemp(path.join(tmpdir(), 'bub-test-'));
	const file = overrides.DATABASE_URL ?? path.join(directory, 'bub.db');
	const port = await freePort();
	const origin = `http://localhost:${port}`;

	const dnsFile = path.join(directory, 'dns.json');
	const dnsRecords: Records = { txt: {}, cname: {}, ns: {}, here: [], outdated: {} };
	const writeDns = () => writeFile(dnsFile, JSON.stringify(dnsRecords));
	await writeDns();

	const cloudflareFile = path.join(directory, 'cloudflare.json');
	const cloudflareState: CloudflareState = { zones: {}, log: [], probes: {} };
	const writeCloudflare = () => writeFile(cloudflareFile, JSON.stringify(cloudflareState));
	await writeCloudflare();

	const stubs = ['dns', 'cloudflare', 'gravatar', 'remote-pictures', 'locations'].flatMap(
		(name) => ['--import', pathToFileURL(path.resolve(`tests/support/${name}.ts`)).href]
	);

	const server = spawn(process.execPath, [...stubs, 'build'], {
		env: productionEnvironment({
			DATABASE_URL: file,
			TEST_DNS_FILE: dnsFile,
			TEST_CLOUDFLARE_FILE: cloudflareFile,
			ORIGIN: origin,
			BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
			PORT: String(port),
			ADDRESS_HEADER,
			...overrides
		}),
		stdio: 'pipe'
	});
	const exited = once(server, 'exit');

	let output = '';
	const listening = new Promise<void>((resolve) => {
		for (const stream of [server.stdout, server.stderr]) {
			stream.on('data', (chunk: Buffer) => {
				output += chunk.toString();
				if (output.includes('Listening on')) resolve();
			});
		}
	});
	const started = await Promise.race([listening.then(() => true), exited.then(() => false)]);
	if (!started) {
		await rm(directory, { recursive: true, force: true });
		throw new Error(`The server didn't start.\n${output}`);
	}

	const db = new Database(file);

	const runCommand = (name: string, parameters: string[]) => {
		const { status, stdout, stderr } = spawnSync(
			process.execPath,
			[`src/commands/${name}.ts`, ...parameters],
			{ env: { ...process.env, DATABASE_URL: file, ORIGIN: origin }, encoding: 'utf8' }
		);
		return { status, output: stdout + stderr };
	};

	return {
		db,
		origin,
		visitor: (address?: string) => new Visitor(origin, address),

		/** Sets the TXT records of a name, each in the pieces DNS would send, or an error code. */
		publish(name: string, records: string[][] | string) {
			dnsRecords.txt[name] = records;
			return writeDns();
		},

		/** Sets the CNAME or NS records of a name. */
		setDns(type: 'cname' | 'ns', name: string, answers: string[]) {
			dnsRecords[type][name] = answers;
			return writeDns();
		},

		/** Makes a domain lead to this machine, for lookups by the server. */
		pointHere(hostname: string) {
			dnsRecords.here.push(hostname);
			return writeDns();
		},

		/** Makes the usual resolver stick to an old address for a name, or to there being none. */
		setOutdated(name: string, address: string | null) {
			dnsRecords.outdated[name] = address;
			return writeDns();
		},

		/** Configures a simulated Cloudflare error page when bub probes a domain. */
		async setCloudflareProbe(hostname: string, probe: CloudflareProbe) {
			const current = JSON.parse(await readFile(cloudflareFile, 'utf8')) as CloudflareState;
			current.probes[hostname] = probe;
			await writeFile(cloudflareFile, JSON.stringify(current));
			if (!dnsRecords.here.includes(hostname)) {
				dnsRecords.here.push(hostname);
				await writeDns();
			}
		},

		/** Reads the mock Cloudflare for SaaS state. */
		async cloudflareState(): Promise<CloudflareState> {
			return JSON.parse(await readFile(cloudflareFile, 'utf8')) as CloudflareState;
		},

		/** Sets a delay (ms) on mock Cloudflare POST /custom_hostnames calls. */
		async setCloudflareCreateDelay(ms: number) {
			const current = JSON.parse(await readFile(cloudflareFile, 'utf8')) as CloudflareState;
			current.createDelayMs = ms;
			await writeFile(cloudflareFile, JSON.stringify(current));
		},

		/** Opens an address on a short domain. Uses `node:http` because fetch controls the Host header. */
		async open(
			host: string,
			target: string,
			{
				method = 'GET',
				referrer,
				userAgent = BROWSER,
				headers,
				form
			}: {
				method?: string;
				referrer?: string;
				userAgent?: string | null;
				headers?: Record<string, string>;
				/** Sent the way a browser submits a form on the page it is on. */
				form?: Record<string, string>;
			} = {}
		): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
			const sent = request(`${origin}${target}`, {
				method: form ? 'POST' : method,
				headers: {
					host,
					[ADDRESS_HEADER]: randomAddress(),
					...(form && {
						origin: `https://${host}`,
						'content-type': 'application/x-www-form-urlencoded'
					}),
					...(referrer && { referer: referrer }),
					...(userAgent !== null && { 'user-agent': userAgent }),
					...headers
				}
			}).end(form && new URLSearchParams(form).toString());
			const [response] = (await once(sent, 'response')) as [IncomingMessage];
			let body = '';
			for await (const chunk of response) body += String(chunk);
			return { status: response.statusCode!, headers: response.headers, body };
		},

		/** Adds past visits to a link, as bub does for new ones. */
		addClicks(
			link: string,
			clicks: {
				at: number;
				hostname?: string;
				path?: string;
				referrer?: string | null;
				bot?: boolean;
				browser?: string;
				os?: string;
				device?: string;
				campaign?: string;
				country?: string;
				region?: string;
				city?: string;
			}[]
		) {
			const count = db.prepare("INSERT INTO click_pending (kind, body) VALUES ('click', ?)");
			const own = db
				.prepare(
					'SELECT hostname, organization_id FROM domain JOIN link ON link.domain_id = domain.id WHERE link.id = ?'
				)
				.get(link) as { hostname: string; organization_id: string };
			db.transaction(() => {
				for (const click of clicks) {
					const {
						at,
						hostname = own.hostname,
						path = 'menu',
						referrer = null,
						bot = false
					} = click;
					const { browser = '', os = '', device = '', campaign = '' } = click;
					const { country = '', region = '', city = '' } = click;
					const known = (value: string) => (bot ? '' : value);
					count.run(
						JSON.stringify({
							organizationId: own.organization_id,
							linkId: link,
							hour: Math.floor(at / 3_600_000),
							hostname,
							path,
							site: known(referrer ? new URL(referrer).hostname : ''),
							browser: known(browser),
							os: known(os),
							device: known(device),
							utmSource: '',
							utmMedium: '',
							utmCampaign: known(campaign),
							utmTerm: '',
							utmContent: '',
							country: known(country),
							region: known(region),
							city: known(city),
							bot
						})
					);
				}
			})();
		},

		/** Deletes every click. */
		forgetClicks() {
			db.exec(
				"INSERT INTO click_pending (kind, body) SELECT 'forget-organization', id FROM organization"
			);
		},

		/**
		 * Asks the counts something. Only the server can read their file while it runs, so this gets
		 * a copy the way a backup does, which takes a moment.
		 */
		async inCounts<Row extends Record<string, unknown>>(query: string): Promise<Row[]> {
			const counts = `${file}-clicks`;
			const copy = path.join(directory, `counts-${randomBytes(4).toString('hex')}`);
			await writeFile(`${counts}.request`, randomBytes(8).toString('hex'));
			try {
				await expect.poll(() => existsSync(`${counts}.snapshot`), { timeout: 10_000 }).toBe(true);
				await rename(`${counts}.snapshot`, copy);
			} finally {
				await rm(`${counts}.request`, { force: true });
			}
			const instance = await DuckDBInstance.create(copy, { access_mode: 'READ_ONLY' });
			const connection = await instance.connect();
			try {
				return (await connection.runAndReadAll(query)).getRowObjects() as Row[];
			} finally {
				connection.closeSync();
				instance.closeSync();
			}
		},

		/** Runs the reset-password command on the server. */
		resetPassword: (...parameters: string[]) => runCommand('reset-password', parameters),

		/** Runs the disable-two-factor command on the server. */
		disableTwoFactor: (...parameters: string[]) => runCommand('disable-two-factor', parameters),

		/** Ends the server at once, as when the power goes out. */
		async kill() {
			db.close();
			server.kill('SIGKILL');
			await exited;
			await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
		},

		async stop() {
			db.close();
			server.kill();
			await exited;
			await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
		},

		/** Creates an account called `name` and returns it signed in. */
		async signUp(name: string, invitation?: string): Promise<Visitor> {
			const visitor = new Visitor(origin);
			const reply = await visitor.submit(invitation ? `/signup?invite=${invitation}` : '/signup', {
				name,
				email: emailOf(name),
				password: PASSWORD
			});
			expect(reply.status, `signing up ${name}`).toBe(303);
			return visitor;
		},

		/** Creates an organization and returns its slug. */
		async createOrganization(owner: Visitor, name: string): Promise<string> {
			const reply = await owner.submit('/new', { name });
			expect(reply.status, `creating ${name}`).toBe(303);
			return reply.location!.replace('/o/', '');
		},

		/** Invites an address and returns the id in the invitation link. */
		async invite(admin: Visitor, slug: string, email: string, role = 'viewer'): Promise<string> {
			const reply = await admin.submit(`/o/${slug}/settings/members?/invite`, { email, role });
			expect(reply.status, `inviting ${email}`).toBe(200);
			return db
				.prepare<[string], { id: string }>(
					"SELECT id FROM invitation WHERE email = ? AND status = 'pending'"
				)
				.get(email)!.id;
		},

		userId(name: string): string {
			return db
				.prepare<[string], { id: string }>('SELECT id FROM user WHERE email = ?')
				.get(emailOf(name))!.id;
		},

		hasAccount(email: string): boolean {
			return db.prepare('SELECT 1 FROM user WHERE email = ?').get(email) !== undefined;
		}
	};
}

export const emailOf = (name: string) => `${name.toLowerCase()}@example.com`;

async function freePort(): Promise<number> {
	const probe = createServer().listen(0);
	await once(probe, 'listening');
	const { port } = probe.address() as AddressInfo;
	probe.close();
	await once(probe, 'close');
	return port;
}
