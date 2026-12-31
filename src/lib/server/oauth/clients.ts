/** The programs that can ask for access: those of organizations and those that registered themselves. */
import { and, desc, eq, isNull, lt, notExists, sql } from 'drizzle-orm';
import {
	isRegisteredRedirect,
	MAX_APP_NAME_LENGTH,
	MAX_REDIRECT_URIS,
	redirectProblem
} from '#lib/oauth.ts';
import { db } from '#lib/server/db/index.ts';
import { oauthClient, oauthGrant, user } from '#lib/server/db/schema.ts';
import { hashOf, newSecret, sameHash } from './secrets.ts';

/** How long a program that registered itself is kept after anyone last let it in, in milliseconds. */
const UNUSED_FOR = 30 * 24 * 60 * 60 * 1000;

type NewClient = { name: string; redirectUris: string[]; confidential: boolean };

/** What is wrong with what a program is to be registered with, or null. */
function clientProblem({ name, redirectUris }: NewClient): string | null {
	if (!name) return 'Enter a name.';
	if (name.length > MAX_APP_NAME_LENGTH) return `Use at most ${MAX_APP_NAME_LENGTH} characters.`;
	if (redirectUris.length === 0) return 'Enter an address to send people back to.';
	if (redirectUris.length > MAX_REDIRECT_URIS) {
		return `Use at most ${MAX_REDIRECT_URIS} addresses to send people back to.`;
	}
	for (const uri of redirectUris) {
		const problem = redirectProblem(uri);
		if (problem) return `${uri} ${problem}.`;
	}
	return null;
}

/**
 * Registers a program and returns its id, and its secret if it keeps one, which is the only time
 * anyone gets to see that. Returns why it can't be registered instead, if it can't.
 */
export function createClient(
	owner: { organizationId: string; userId: string } | null,
	input: NewClient
): { id: string; secret: string | null } | { message: string } {
	const client = {
		...input,
		name: input.name.trim(),
		redirectUris: [...new Set(input.redirectUris)]
	};
	const message = clientProblem(client);
	if (message) return { message };

	const secret = client.confidential ? newSecret('secret') : null;
	const { id } = db
		.insert(oauthClient)
		.values({
			organizationId: owner?.organizationId ?? null,
			createdBy: owner?.userId ?? null,
			name: client.name,
			secretHash: secret && hashOf(secret),
			redirectUris: client.redirectUris
		})
		.returning({ id: oauthClient.id })
		.get();
	return { id, secret };
}

/**
 * Forgets the programs that registered themselves and that nobody has let in for long. Counted
 * from the last time someone did, because a program keeps its id and comes back with it.
 */
export function forgetUnusedClients() {
	db.delete(oauthClient)
		.where(
			and(
				isNull(oauthClient.organizationId),
				lt(sql`coalesce(${oauthClient.usedAt}, ${oauthClient.createdAt})`, Date.now() - UNUSED_FOR),
				notExists(
					db
						.select({ one: sql`1` })
						.from(oauthGrant)
						.where(eq(oauthGrant.clientId, oauthClient.id))
				)
			)
		)
		.run();
}

export const listClients = (organizationId: string) =>
	db
		.select({
			id: oauthClient.id,
			name: oauthClient.name,
			redirectUris: oauthClient.redirectUris,
			confidential: sql<number>`${oauthClient.secretHash} is not null`.mapWith(Boolean),
			/** Null once the account is deleted. */
			creator: user.name,
			createdAt: oauthClient.createdAt
		})
		.from(oauthClient)
		.leftJoin(user, eq(user.id, oauthClient.createdBy))
		.where(eq(oauthClient.organizationId, organizationId))
		.orderBy(desc(oauthClient.createdAt), desc(oauthClient.id))
		.all();

/** Deletes a program of an organization, and with it the access anyone gave it. */
export const deleteClient = (organizationId: string, id: string) =>
	db
		.delete(oauthClient)
		.where(and(eq(oauthClient.id, id), eq(oauthClient.organizationId, organizationId)))
		.run().changes > 0;

export type Client = NonNullable<ReturnType<typeof findClient>>;

export const findClient = (id: string) =>
	db
		.select({
			id: oauthClient.id,
			name: oauthClient.name,
			secretHash: oauthClient.secretHash,
			redirectUris: oauthClient.redirectUris,
			/** The organization that registered it. Null if it registered itself. */
			organizationId: oauthClient.organizationId
		})
		.from(oauthClient)
		.where(eq(oauthClient.id, id))
		.get();

export const mayRedirectTo = (client: Client, uri: string) =>
	isRegisteredRedirect(client.redirectUris, uri);

/**
 * The program a request to the token endpoint comes from, going by its `Authorization` header or
 * its form. One with a secret has to send it. Returns null if that isn't a program bub knows.
 */
export function authenticateClient(headers: Headers, form: URLSearchParams): Client | null {
	let id = form.get('client_id');
	let secret = form.get('client_secret');
	const [, basic] = /^Basic +(\S+)$/i.exec(headers.get('authorization')?.trim() ?? '') ?? [];
	if (basic) {
		const [name, ...rest] = Buffer.from(basic, 'base64').toString().split(':');
		// RFC 6749 has both encoded like a form before they are joined.
		try {
			id = decodeURIComponent(name);
			secret = decodeURIComponent(rest.join(':'));
		} catch {
			return null;
		}
	}
	const client = id ? findClient(id) : undefined;
	if (!client) return null;
	if (client.secretHash && !sameHash(client.secretHash, hashOf(secret ?? ''))) return null;
	return client;
}
