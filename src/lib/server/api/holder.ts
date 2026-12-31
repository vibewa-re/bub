import type { Scope } from '#lib/api/keys.ts';
import { findKeyHolder } from '#lib/server/api-keys.ts';
import { findTokenHolder } from '#lib/server/oauth/grants.ts';
import { STARTS } from '#lib/server/oauth/secrets.ts';

/** In whose name a request to the API or over MCP is answered. */
export type Holder = {
	/** Null for a key that may do everything. */
	scopes: Scope[] | null;
	organization: { id: string; name: string; slug: string };
	/** The member that a program acts for. Null with a key, which belongs to the organization. */
	userId: string | null;
};

/**
 * Whose API key or access token a request comes with, going by its `Authorization` header, or
 * null if nobody's.
 */
export function findHolder(headers: Headers): Holder | null {
	const [, token] = /^Bearer +(\S+)$/i.exec(headers.get('authorization')?.trim() ?? '') ?? [];
	if (!token) return null;
	return token.startsWith(STARTS.access) ? findTokenHolder(token) : findKeyHolder(token);
}
