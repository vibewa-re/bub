import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, isNull, lt, or } from 'drizzle-orm';
import { isScope, MAX_KEY_NAME_LENGTH, scopeAreas, type Scope } from '#lib/api/keys.ts';
import { db } from '#lib/server/db/index.ts';
import { apiKey, organization, user } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';

/** Lets people and secret scanners tell what a key is for. */
const START = 'bub_';
/** How much of a key stays readable, to tell keys apart. */
const PREFIX_LENGTH = START.length + 4;
/** How long a key counts as just used, in milliseconds, so that requests don't each write. */
const USE_INTERVAL = 60_000;

const hashOf = (key: string) => createHash('sha256').update(key).digest('hex');

export const listKeys = (organizationId: string) =>
	db
		.select({
			id: apiKey.id,
			name: apiKey.name,
			prefix: apiKey.prefix,
			scopes: apiKey.scopes,
			/** Null once the account is deleted. */
			creator: user.name,
			lastUsedAt: apiKey.lastUsedAt,
			createdAt: apiKey.createdAt
		})
		.from(apiKey)
		.leftJoin(user, eq(user.id, apiKey.createdBy))
		.where(eq(apiKey.organizationId, organizationId))
		.orderBy(desc(apiKey.createdAt), desc(apiKey.id))
		.all();

/**
 * What the form says a key may do: null for everything, or the scopes chosen for each area.
 * Returns undefined if that is nothing at all.
 */
export function readScopes(data: FormData): Scope[] | null | undefined {
	if (text(data, 'permissions') !== 'restricted') return null;
	const chosen = scopeAreas
		.map(({ area }) => `${area}:${text(data, `scope-${area}`)}`)
		.filter(isScope);
	return chosen.length > 0 ? chosen : undefined;
}

/**
 * Creates a key and returns it, which is the only time anyone gets to see it. Returns why it
 * can't be created instead, if it can't.
 */
export function createKey(
	organizationId: string,
	userId: string,
	input: { name: string; scopes: Scope[] | null | undefined }
): { key: string } | { message: string } {
	const name = input.name.trim();
	if (!name) return { message: 'Enter a name.' };
	if (name.length > MAX_KEY_NAME_LENGTH) {
		return { message: `Use at most ${MAX_KEY_NAME_LENGTH} characters.` };
	}
	if (input.scopes === undefined) return { message: 'Choose something the key can do.' };

	const key = START + randomBytes(24).toString('base64url');
	db.insert(apiKey)
		.values({
			organizationId,
			name,
			prefix: key.slice(0, PREFIX_LENGTH),
			hash: hashOf(key),
			scopes: input.scopes,
			createdBy: userId
		})
		.run();
	return { key };
}

/** Returns whether there was such a key. */
export const revokeKey = (organizationId: string, id: string) =>
	db
		.delete(apiKey)
		.where(and(eq(apiKey.id, id), eq(apiKey.organizationId, organizationId)))
		.run().changes > 0;

export type KeyHolder = {
	keyId: string;
	/** Null for a key that may do everything. */
	scopes: Scope[] | null;
	organization: { id: string; name: string; slug: string };
};

/** Whose key a request comes with, going by its `Authorization` header, or null if nobody's. */
export function findKeyHolder(headers: Headers): KeyHolder | null {
	const [, key] = /^Bearer +(\S+)$/i.exec(headers.get('authorization')?.trim() ?? '') ?? [];
	if (!key?.startsWith(START)) return null;

	const found = db
		.select({
			keyId: apiKey.id,
			scopes: apiKey.scopes,
			id: organization.id,
			name: organization.name,
			slug: organization.slug
		})
		.from(apiKey)
		.innerJoin(organization, eq(organization.id, apiKey.organizationId))
		.where(eq(apiKey.hash, hashOf(key)))
		.get();
	if (!found) return null;

	const now = Date.now();
	db.update(apiKey)
		.set({ lastUsedAt: new Date(now) })
		.where(
			and(
				eq(apiKey.id, found.keyId),
				or(isNull(apiKey.lastUsedAt), lt(apiKey.lastUsedAt, new Date(now - USE_INTERVAL)))
			)
		)
		.run();

	const { keyId, scopes, ...holder } = found;
	return { keyId, scopes, organization: holder };
}
