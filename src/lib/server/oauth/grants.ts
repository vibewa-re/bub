/**
 * The access that people give programs, and the codes and tokens it takes. A program gets into
 * one organization in the name of one member, so what it can do ends where that member's role does,
 * and all of it ends when they leave.
 */
import { createHash } from 'node:crypto';
import { ORIGIN } from '$app/env/private';
import { and, desc, eq, gt, isNull, lt, notExists, or, sql } from 'drizzle-orm';
import { isScope, scopes as allScopes, withinRole, type Scope } from '#lib/api/keys.ts';
import { roleOf, type Role } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import {
	member,
	oauthClient,
	oauthCode,
	oauthGrant,
	oauthSpentToken,
	oauthToken,
	organization,
	user
} from '#lib/server/db/schema.ts';
import { findClient, mayRedirectTo, type Client } from './clients.ts';
import { hashOf, newSecret } from './secrets.ts';

/** How long a code can be traded for tokens, in milliseconds. */
const CODE_LIFETIME = 5 * 60 * 1000;
/** How long an access token works, in seconds. Programs get a new one with their refresh token. */
const ACCESS_LIFETIME = 60 * 60;
/** How long a refresh token that isn't used stays good, in milliseconds. */
const REFRESH_LIFETIME = 60 * 24 * 60 * 60 * 1000;
/** How long a refresh token that was just replaced may come again without ending anything. */
const REUSE_GRACE = 10_000;
/** How long access counts as just used, in milliseconds, so that requests don't each write. */
const USE_INTERVAL = 60_000;

/** Ends a request of a program with what OAuth says went wrong. */
export class OAuthError extends Error {
	readonly code: string;
	readonly status: number;

	constructor(code: string, message: string, status = 400) {
		super(message);
		this.code = code;
		this.status = status;
	}
}

export type AuthorizationRequest = {
	client: Client;
	redirectUri: string;
	scopes: Scope[];
	challenge: string;
	state: string | null;
};

/** Where to send someone back to: with a code, or with why there is none. */
export function answerLocation(
	{ redirectUri, state }: Pick<AuthorizationRequest, 'redirectUri' | 'state'>,
	answer: { code: string } | { error: string; error_description: string }
): string {
	const url = new URL(redirectUri);
	for (const [name, value] of Object.entries(answer)) url.searchParams.set(name, value);
	if (state !== null) url.searchParams.set('state', state);
	// Lets the program tell that the answer is from here and not from another server it uses.
	url.searchParams.set('iss', ORIGIN);
	return url.href;
}

/** Whether a program names something of this instance as what it wants to use. */
function isOwnResource(resource: string) {
	return URL.parse(resource)?.origin === new URL(ORIGIN).origin;
}

/**
 * Reads what a program asks for when it sends someone here, or returns a `message` about what is
 * wrong with it. That is for the person and doesn't go back to the program, although OAuth has it
 * that way: anyone can register a program, and a request that is wrong on purpose would send
 * people from here to wherever that program likes, without their doing anything.
 */
export function readAuthorization(
	query: URLSearchParams
): { message: string } | { request: AuthorizationRequest } {
	const client = findClient(query.get('client_id') ?? '');
	if (!client) return { message: "bub doesn't know the app that sent you here." };
	const redirectUri = query.get('redirect_uri') ?? '';
	if (!mayRedirectTo(client, redirectUri)) {
		return { message: `${client.name} wants to send you on to an address it isn't set up for.` };
	}

	const state = query.get('state');
	const refuse = (problem: string) => ({
		message: `${client.name} asked for access in a way that bub can't go along with: ${problem}`
	});
	if (query.get('response_type') !== 'code') {
		return refuse('only `response_type=code` is supported.');
	}
	const challenge = query.get('code_challenge') ?? '';
	if (query.get('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(challenge)) {
		return refuse('it has to send a `code_challenge` made with S256.');
	}
	if (query.getAll('resource').some((resource) => !isOwnResource(resource))) {
		return refuse('the `resource` is not on this server.');
	}

	const named = (query.get('scope') ?? '').split(' ').filter(Boolean);
	const asked = named.filter(isScope);
	// Scopes that bub doesn't know are left out, but not all of them: that would turn a request
	// for something else into one for everything.
	if (named.length > 0 && asked.length === 0) {
		return refuse('none of the scopes in `scope` exist here.');
	}
	return {
		request: {
			client,
			redirectUri,
			// A program that names none gets what there is, as far as the member's role goes.
			scopes:
				asked.length > 0 ? allScopes.filter((scope) => asked.includes(scope)) : [...allScopes],
			challenge,
			state
		}
	};
}

/**
 * Remembers that someone lets a program into an organization, and returns the code for it. The
 * scopes are those the page showed, so only what their role reaches at this moment: more needs
 * asking again, even if they get a higher role later.
 */
export function allow(
	{ client, redirectUri, scopes: asked, challenge }: AuthorizationRequest,
	userId: string,
	{ id: organizationId, memberId, role }: { id: string; memberId: string; role: Role }
): string {
	const scopes = withinRole(asked, role);
	const code = newSecret('code');
	db.transaction((tx) => {
		const grant = tx
			.insert(oauthGrant)
			.values({ clientId: client.id, userId, organizationId, memberId })
			.onConflictDoUpdate({
				target: [oauthGrant.clientId, oauthGrant.userId, oauthGrant.organizationId],
				set: { memberId }
			})
			.returning({ id: oauthGrant.id })
			.get();
		tx.update(oauthClient).set({ usedAt: new Date() }).where(eq(oauthClient.id, client.id)).run();
		tx.insert(oauthCode)
			.values({
				hash: hashOf(code),
				grantId: grant.id,
				redirectUri,
				challenge,
				scopes,
				expiresAt: new Date(Date.now() + CODE_LIFETIME)
			})
			.run();
	});
	return code;
}

type Tokens = {
	access_token: string;
	token_type: 'Bearer';
	expires_in: number;
	refresh_token: string;
	scope: string;
};

/** New tokens, and when each stops working. */
function mint() {
	const access = newSecret('access');
	const refresh = newSecret('refresh');
	const now = Date.now();
	return {
		access,
		refresh,
		columns: {
			accessHash: hashOf(access),
			accessExpiresAt: new Date(now + ACCESS_LIFETIME * 1000),
			refreshHash: hashOf(refresh),
			refreshExpiresAt: new Date(now + REFRESH_LIFETIME)
		}
	};
}

const tokensOf = ({ access, refresh }: ReturnType<typeof mint>, scopes: Scope[]): Tokens => ({
	access_token: access,
	token_type: 'Bearer',
	expires_in: ACCESS_LIFETIME,
	refresh_token: refresh,
	scope: scopes.join(' ')
});

const invalidGrant = (message: string) => new OAuthError('invalid_grant', message);

/** Trades the code from `allow` for tokens. Only the program that began with the challenge can. */
export function redeemCode(client: Client, form: URLSearchParams): Tokens {
	const now = new Date();
	db.delete(oauthCode).where(lt(oauthCode.expiresAt, now)).run();
	db.delete(oauthToken).where(lt(oauthToken.refreshExpiresAt, now)).run();
	db.delete(oauthSpentToken).where(lt(oauthSpentToken.expiresAt, now)).run();

	// Gone whatever comes of it, so that a code is never good for a second try.
	const codeHash = hashOf(form.get('code') ?? '');
	const code = db.delete(oauthCode).where(eq(oauthCode.hash, codeHash)).returning().get();
	const grant = code && db.select().from(oauthGrant).where(eq(oauthGrant.id, code.grantId)).get();
	if (!code || !grant || grant.clientId !== client.id) {
		// A code that comes a second time was seen by someone it wasn't meant for, so what the
		// first time gave out stops working too.
		db.delete(oauthToken).where(eq(oauthToken.codeHash, codeHash)).run();
		throw invalidGrant('The code is wrong, expired or was already used.');
	}
	const redirectUri = form.get('redirect_uri');
	if (redirectUri !== null && redirectUri !== code.redirectUri) {
		throw invalidGrant('The `redirect_uri` is not the one the code was sent to.');
	}
	const verifier = form.get('code_verifier') ?? '';
	if (
		!/^[\w.~-]{43,128}$/.test(verifier) ||
		createHash('sha256').update(verifier).digest('base64url') !== code.challenge
	) {
		throw invalidGrant('The `code_verifier` does not match the challenge.');
	}

	const minted = mint();
	db.insert(oauthToken)
		.values({ grantId: grant.id, scopes: code.scopes, codeHash, ...minted.columns })
		.run();
	forgetEmptyGrants(now);
	return tokensOf(minted, code.scopes);
}

/**
 * Forgets that a program was let in once nothing is left that it could use: its tokens ran out,
 * it gave them back, or they were ended. Then it isn't connected any more.
 */
function forgetEmptyGrants(now: Date) {
	const of = (table: typeof oauthToken | typeof oauthCode) =>
		db
			.select({ one: sql`1` })
			.from(table)
			.where(eq(table.grantId, oauthGrant.id));
	db.delete(oauthGrant)
		.where(
			and(
				// Not one that is being made right now, before its code is there.
				lt(oauthGrant.createdAt, new Date(now.getTime() - CODE_LIFETIME)),
				notExists(of(oauthToken)),
				notExists(of(oauthCode))
			)
		)
		.run();
}

/** Replaces both tokens. The old refresh token is good for nothing after that. */
export function refreshTokens(client: Client, form: URLSearchParams): Tokens {
	const hash = hashOf(form.get('refresh_token') ?? '');
	const refused = invalidGrant('The refresh token is wrong, expired or was already used.');

	const found = db
		.select({
			id: oauthToken.id,
			expiresAt: oauthToken.refreshExpiresAt,
			scopes: oauthToken.scopes,
			clientId: oauthGrant.clientId
		})
		.from(oauthToken)
		.innerJoin(oauthGrant, eq(oauthGrant.id, oauthToken.grantId))
		.where(eq(oauthToken.refreshHash, hash))
		.get();
	if (!found) {
		// One that was replaced already, however long ago, is used by someone who shouldn't have
		// it, or by the program after someone else used it. Either way, the tokens that came of
		// it stop working, and the program has to ask the person again.
		// Unless that was a moment ago: then the program asked twice at once, or didn't get the
		// answer and tries again. It is refused, and what the first request got keeps working.
		const spent = db
			.select({ tokenId: oauthSpentToken.tokenId, spentAt: oauthSpentToken.spentAt })
			.from(oauthSpentToken)
			.where(eq(oauthSpentToken.hash, hash))
			.get();
		if (spent && spent.spentAt.getTime() < Date.now() - REUSE_GRACE) {
			db.delete(oauthToken).where(eq(oauthToken.id, spent.tokenId)).run();
		}
		throw refused;
	}
	if (found.clientId !== client.id || found.expiresAt < new Date()) throw refused;

	const minted = mint();
	return db.transaction((tx) => {
		// Only while it still is the refresh token, so that two requests can't both replace it.
		const { changes } = tx
			.update(oauthToken)
			.set(minted.columns)
			.where(and(eq(oauthToken.id, found.id), eq(oauthToken.refreshHash, hash)))
			.run();
		if (changes === 0) throw refused;
		tx.insert(oauthSpentToken)
			.values({ hash, tokenId: found.id, spentAt: new Date(), expiresAt: found.expiresAt })
			.run();
		return tokensOf(minted, found.scopes);
	});
}

/** Makes a token of a program stop working, whichever of the two it is. */
export function revokeToken(client: Client, token: string) {
	const hash = hashOf(token);
	const found = db
		.select({ id: oauthToken.id, clientId: oauthGrant.clientId })
		.from(oauthToken)
		.innerJoin(oauthGrant, eq(oauthGrant.id, oauthToken.grantId))
		.where(or(eq(oauthToken.accessHash, hash), eq(oauthToken.refreshHash, hash)))
		.get();
	if (found?.clientId === client.id) {
		db.delete(oauthToken).where(eq(oauthToken.id, found.id)).run();
	}
}

/**
 * Who an access token stands for and what it can do right now, or null if it doesn't work. That
 * depends on the member's role at this moment, and on their still being a member at all.
 */
export function findTokenHolder(token: string) {
	const found = db
		.select({
			grantId: oauthGrant.id,
			userId: oauthGrant.userId,
			scopes: oauthToken.scopes,
			expiresAt: oauthToken.accessExpiresAt,
			role: member.role,
			id: organization.id,
			name: organization.name,
			slug: organization.slug
		})
		.from(oauthToken)
		.innerJoin(oauthGrant, eq(oauthGrant.id, oauthToken.grantId))
		.innerJoin(organization, eq(organization.id, oauthGrant.organizationId))
		.innerJoin(member, eq(member.id, oauthGrant.memberId))
		.where(eq(oauthToken.accessHash, hashOf(token)))
		.get();
	const now = Date.now();
	if (!found || found.expiresAt.getTime() < now) return null;

	db.update(oauthGrant)
		.set({ lastUsedAt: new Date(now) })
		.where(
			and(
				eq(oauthGrant.id, found.grantId),
				or(isNull(oauthGrant.lastUsedAt), lt(oauthGrant.lastUsedAt, new Date(now - USE_INTERVAL)))
			)
		)
		.run();

	const { id, name, slug, userId, scopes, role } = found;
	return {
		userId,
		scopes: withinRole(scopes, roleOf(role)),
		organization: { id, name, slug }
	};
}

const grantColumns = {
	id: oauthGrant.id,
	app: oauthClient.name,
	lastUsedAt: oauthGrant.lastUsedAt,
	createdAt: oauthGrant.createdAt,
	role: member.role
};

/**
 * Adds what each program can do to a list of them: everything that any of its tokens can, as
 * far as the member's role goes. A program that has no token left isn't connected, and is left out.
 */
function withScopes<Grant extends { id: string; role: string }>(grants: Grant[]) {
	const now = new Date();
	return grants.flatMap(({ role, ...grant }) => {
		const held = db
			.select({ scopes: oauthToken.scopes })
			.from(oauthToken)
			.where(and(eq(oauthToken.grantId, grant.id), gt(oauthToken.refreshExpiresAt, now)))
			.all()
			.flatMap(({ scopes }) => scopes);
		return held.length > 0 ? [{ ...grant, scopes: withinRole(held, roleOf(role)) }] : [];
	});
}

/** The programs that members let into an organization. */
export const listGrants = (organizationId: string) =>
	withScopes(
		db
			.select({ ...grantColumns, member: user.name })
			.from(oauthGrant)
			.innerJoin(oauthClient, eq(oauthClient.id, oauthGrant.clientId))
			.innerJoin(user, eq(user.id, oauthGrant.userId))
			.innerJoin(member, eq(member.id, oauthGrant.memberId))
			.where(eq(oauthGrant.organizationId, organizationId))
			.orderBy(desc(oauthGrant.createdAt), desc(oauthGrant.id))
			.all()
	);

/** The programs that someone let into their organizations, or into one of them. */
export const listOwnGrants = (userId: string, organizationId?: string) =>
	withScopes(
		db
			.select({ ...grantColumns, organization: organization.name })
			.from(oauthGrant)
			.innerJoin(oauthClient, eq(oauthClient.id, oauthGrant.clientId))
			.innerJoin(organization, eq(organization.id, oauthGrant.organizationId))
			.innerJoin(member, eq(member.id, oauthGrant.memberId))
			.where(
				and(
					eq(oauthGrant.userId, userId),
					organizationId ? eq(oauthGrant.organizationId, organizationId) : undefined
				)
			)
			.orderBy(desc(oauthGrant.createdAt), desc(oauthGrant.id))
			.all()
	);

/** Takes back the access of a program, for the organization's admins or for who gave it. */
export const revokeGrant = (id: string, of: { organizationId: string } | { userId: string }) =>
	db
		.delete(oauthGrant)
		.where(
			and(
				eq(oauthGrant.id, id),
				'userId' in of
					? eq(oauthGrant.userId, of.userId)
					: eq(oauthGrant.organizationId, of.organizationId)
			)
		)
		.run().changes > 0;
