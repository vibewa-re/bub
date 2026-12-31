import { seal, unseal } from '#lib/server/sealed.ts';
import { getSettings, saveSettings } from '#lib/server/settings.ts';

const API_BASE = 'https://api.cloudflare.com/client/v4';
const TIMEOUT_MS = 10_000;

export type CloudflareSaasConfig = {
	zoneId: string;
	apiToken: string;
	/** The hostname users CNAME their short domains to. */
	cnameTarget: string;
};

type CloudflareResponse<T> = {
	success?: boolean;
	errors?: { code?: number; message?: string }[];
	result?: T;
};

export const isCloudflareSaasOn = () => getSettings().cloudflareSaas !== null;

export const getCloudflareSaasConfig = () =>
	unseal<CloudflareSaasConfig>(getSettings().cloudflareSaas, 'Cloudflare for SaaS settings');

export async function saveCloudflareSaasConfig(config: CloudflareSaasConfig | null): Promise<void> {
	saveSettings({ cloudflareSaas: config ? await seal(config) : null });
}

async function callCloudflare<T>(
	path: string,
	apiToken: string,
	init: { method?: string; body?: unknown } = {}
): Promise<{ status: number; data: CloudflareResponse<T> | null }> {
	const response = await fetch(`${API_BASE}${path}`, {
		method: init.method ?? 'GET',
		signal: AbortSignal.timeout(TIMEOUT_MS),
		headers: {
			authorization: `Bearer ${apiToken}`,
			...(init.body !== undefined && { 'content-type': 'application/json' })
		},
		...(init.body !== undefined && { body: JSON.stringify(init.body) })
	});
	const data = (await response.json().catch(() => null)) as CloudflareResponse<T> | null;
	return { status: response.status, data };
}

function errorDetail(data: CloudflareResponse<unknown> | null): string | null {
	const message = data?.errors?.find((error) => error.message)?.message;
	return message ? message.trim() : null;
}

/** Verifies the zone and token against Cloudflare and returns the zone's fallback origin. */
export async function checkCloudflareSaasConfig({
	zoneId,
	apiToken
}: {
	zoneId: string;
	apiToken: string;
}): Promise<{ fallbackOrigin: string } | { error: string }> {
	try {
		const { status, data } = await callCloudflare<{ origin?: string }>(
			`/zones/${encodeURIComponent(zoneId)}/custom_hostnames/fallback_origin`,
			apiToken
		);
		if (status === 401 || status === 403) {
			return {
				error:
					'Cloudflare rejected the token. Make sure it has SSL and Certificates: Edit permission for this zone.'
			};
		}
		if (status < 200 || status >= 300 || !data?.success || !data.result?.origin) {
			const detail = errorDetail(data);
			return {
				error: detail
					? `Cloudflare returned an error: ${detail}`
					: "Cloudflare for SaaS isn't set up on this zone yet, or has no fallback origin."
			};
		}
		return { fallbackOrigin: data.result.origin };
	} catch {
		return { error: "Couldn't reach Cloudflare's API. Try again in a moment." };
	}
}

/**
 * Registers a verified short domain as a Custom Hostname in Cloudflare for SaaS.
 * Returns `{ id: null }` without error when Cloudflare for SaaS isn't enabled.
 */
export async function registerCustomHostname(
	hostname: string,
	explicitConfig?: CloudflareSaasConfig
): Promise<{ id: string | null; config?: CloudflareSaasConfig; error?: string }> {
	let config: CloudflareSaasConfig | null;
	if (explicitConfig) {
		config = explicitConfig;
	} else {
		if (!isCloudflareSaasOn()) return { id: null };
		config = await getCloudflareSaasConfig();
		if (!config) {
			return {
				id: null,
				error:
					"Cloudflare for SaaS settings can't be read. Ask an administrator to save them again."
			};
		}
	}

	const basePath = `/zones/${encodeURIComponent(config.zoneId)}/custom_hostnames`;
	try {
		const { status, data } = await callCloudflare<{ id?: string }>(basePath, config.apiToken, {
			method: 'POST',
			body: { hostname, ssl: { method: 'http', type: 'dv' } }
		});
		if (status >= 200 && status < 300 && data?.success && data.result?.id) {
			return { id: data.result.id, config };
		}

		// Already registered on this zone (e.g. re-added after an earlier error): look up its id.
		const duplicate = status === 409 || data?.errors?.some((error) => error.code === 1406);
		if (duplicate) {
			const lookup = await callCloudflare<{ id?: string }[]>(
				`${basePath}?hostname=${encodeURIComponent(hostname)}`,
				config.apiToken
			);
			const existingId = lookup.data?.result?.[0]?.id;
			if (existingId) return { id: existingId, config };
		}

		const detail = errorDetail(data);
		return {
			id: null,
			error: detail
				? `Could not register this domain with Cloudflare: ${detail}`
				: 'Could not register this domain with Cloudflare. Try again in a moment.'
		};
	} catch {
		return {
			id: null,
			error: "Couldn't reach Cloudflare to register this domain. Try again in a moment."
		};
	}
}

/** Removes custom hostnames from a specific Cloudflare zone. Logs failures without throwing. */
export async function removeCustomHostnamesWithConfig(
	config: Pick<CloudflareSaasConfig, 'zoneId' | 'apiToken'>,
	ids: string[]
): Promise<void> {
	if (ids.length === 0) return;

	const basePath = `/zones/${encodeURIComponent(config.zoneId)}/custom_hostnames`;
	await Promise.all(
		ids.map(async (id) => {
			try {
				const { status, data } = await callCloudflare<unknown>(
					`${basePath}/${encodeURIComponent(id)}`,
					config.apiToken,
					{ method: 'DELETE' }
				);
				if (status !== 404 && (status < 200 || status >= 300 || !data?.success)) {
					console.error(
						`Failed to delete Cloudflare custom hostname ${id}:`,
						errorDetail(data) ?? `HTTP ${status}`
					);
				}
			} catch (cause) {
				console.error(`Failed to delete Cloudflare custom hostname ${id}:`, cause);
			}
		})
	);
}

/** Removes custom hostnames from the active Cloudflare for SaaS zone. Logs failures without throwing. */
export async function removeCustomHostnames(ids: string[]): Promise<void> {
	if (ids.length === 0 || !isCloudflareSaasOn()) return;
	const config = await getCloudflareSaasConfig();
	if (!config) return;
	await removeCustomHostnamesWithConfig(config, ids);
}
