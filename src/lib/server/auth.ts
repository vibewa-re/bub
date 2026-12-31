import { ORIGIN, BETTER_AUTH_SECRET } from '$app/env/private';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import type { RequestEvent } from '@sveltejs/kit';
import { getAuthenticatorName, passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import { parseSetCookieHeader, toCookieOptions } from 'better-auth/cookies';
import { organization } from 'better-auth/plugins/organization';
import { adminAc, memberAc } from 'better-auth/plugins/organization/access';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { passkey as passkeyTable, user } from '#lib/server/db/schema.ts';
import { isEmailOn } from '#lib/server/email/config.ts';
import { sendEmailInBackground } from '#lib/server/email/deliver.ts';
import {
	existingAccountMessage,
	passwordResetMessage,
	verificationMessage
} from '#lib/server/email/messages.ts';
import { canCreateOrganization } from '#lib/server/settings.ts';
import { signupRefusal } from '#lib/server/signup.ts';

/** Set by the server hook on every request, so a client-sent value never survives. */
export const CLIENT_IP_HEADER = 'x-bub-client-ip';

/** Carries the id of the invitation someone signs up with. */
export const INVITE_HEADER = 'x-bub-invite';

const { hostname } = new URL(ORIGIN);

const createAuth = (withEmail: boolean) =>
	betterAuth({
		appName: 'bub',
		baseURL: ORIGIN,
		secret: BETTER_AUTH_SECRET,
		database: drizzleAdapter(db, { provider: 'sqlite' }),
		emailAndPassword: {
			enabled: true,
			requireEmailVerification: withEmail,
			revokeSessionsOnPasswordReset: true,
			sendResetPassword: withEmail
				? ({ user, token }) => {
						sendEmailInBackground(passwordResetMessage(user.email, token));
						return Promise.resolve();
					}
				: undefined,
			// The link was sent to the address, so using it proves the address too. The other way to
			// get one is the reset-password command, and whoever runs bub can vouch for an address.
			onPasswordReset: ({ user: { id } }) => {
				db.update(user).set({ emailVerified: true }).where(eq(user.id, id)).run();
				return Promise.resolve();
			},
			onExistingUserSignUp: ({ user }) => {
				sendEmailInBackground(existingAccountMessage(user.email));
				return Promise.resolve();
			}
		},
		emailVerification: {
			sendOnSignIn: withEmail,
			autoSignInAfterVerification: true,
			sendVerificationEmail: withEmail
				? ({ user, url }) => {
						sendEmailInBackground(verificationMessage(user.email, url));
						return Promise.resolve();
					}
				: undefined
		},
		// Better Auth lets people add a passkey while their session is new. bub asks for the password
		// instead, however old the session is, so the only way to start is `passkeyOptions`.
		disabledPaths: ['/passkey/generate-register-options'],
		session: { freshAge: 0 },
		rateLimit: {
			// Off by default unless NODE_ENV is "production", which `node build` doesn't set.
			enabled: true,
			customRules: {
				// Guessing passwords must not be easier here than when logging in.
				'/verify-password': { window: 60, max: 5 },
				'/two-factor/enable': { window: 60, max: 5 },
				'/two-factor/disable': { window: 60, max: 5 },
				'/two-factor/generate-backup-codes': { window: 60, max: 5 },
				'/two-factor/get-totp-uri': { window: 60, max: 5 },
				// Every signup sends an email to an address the visitor chooses.
				...(withEmail && { '/sign-up/email': { window: 60, max: 5 } })
			}
		},
		advanced: { ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] } },
		user: {
			additionalFields: {
				/** Administers the whole instance, unlike the `admin` role inside an organization. */
				isAdmin: { type: 'boolean', required: true, defaultValue: false, input: false }
			}
		},
		databaseHooks: {
			user: {
				create: {
					before: async (data, context) => {
						// Whoever sets up the instance signs up first and administers it.
						const isAdmin = (await db.$count(user)) === 0;
						const refusal =
							!isAdmin && signupRefusal(data.email, context?.headers?.get(INVITE_HEADER) ?? null);
						if (refusal) {
							// Not a 403: while addresses need verifying, Better Auth reports those as success.
							throw APIError.from('UNPROCESSABLE_ENTITY', {
								code: refusal,
								message: messages[refusal]
							});
						}
						return { data: { ...data, isAdmin } };
					}
				}
			},
			session: {
				create: {
					before: ({ userId }, context) => {
						// The link that confirms an address also logs people in. An inbox is no second
						// factor, so whoever has one confirms the address and then logs in as usual.
						if (context?.path === '/verify-email' && hasTwoFactor(userId)) {
							throw context.redirect('/login?confirmed');
						}
						return Promise.resolve();
					}
				}
			}
		},
		plugins: [
			organization({
				creatorRole: 'admin',
				allowUserToCreateOrganization: (user) =>
					Promise.resolve(canCreateOrganization(user as { isAdmin?: boolean })),
				invitationExpiresIn: 7 * 24 * 60 * 60,
				cancelPendingInvitationsOnReInvite: true,
				roles: { admin: adminAc, editor: memberAc, viewer: memberAc },
				schema: {
					organization: {
						additionalFields: {
							/** Whether pages for visitors, such as the one that asks for a password, show its name and icon. */
							showBranding: {
								type: 'boolean',
								required: true,
								defaultValue: false,
								input: false
							}
						}
					}
				}
			}),
			twoFactor({
				// Tells several instances apart in an authenticator app.
				issuer: hostname,
				// Every login asks for a code. Sessions last long enough without trusted devices.
				trustDeviceMaxAge: 0
			}),
			passkey({
				rpName: 'bub',
				rpID: hostname,
				origin: ORIGIN,
				authenticatorSelection: {
					// Lets people log in without typing their address first.
					residentKey: 'required',
					// A fingerprint, face or PIN on top of the device makes a passkey two factors in one,
					// which is why logging in with one doesn't ask for a code.
					userVerification: 'required'
				},
				registration: {
					// Only used for passkeys that weren't given a name.
					afterVerification: ({ verification }) => ({
						name: getAuthenticatorName(verification.registrationInfo?.aaguid)
					})
				},
				authentication: {
					afterVerification: async ({ clientData }) => {
						if (withEmail) await requireConfirmedAddress(clientData.id);
					}
				}
			})
		]
	});

export const auth = createAuth(false);
const authWithEmail = createAuth(true);

/**
 * The instance that signs people up and in. Better Auth fixes at startup whether addresses
 * need verifying, but administrators can turn email on and off while bub runs.
 */
export const currentAuth = () => (isEmailOn() ? authWithEmail : auth);

/**
 * Whether logging in with the password takes a code as well. Reads the database, because the
 * session in `locals` is from before the action that may just have changed this.
 */
export const hasTwoFactor = (userId: string) =>
	db.select({ on: user.twoFactorEnabled }).from(user).where(eq(user.id, userId)).get()?.on ?? false;

/** Better Auth only checks this for passwords. Sends a new link too, as logging in with one does. */
async function requireConfirmedAddress(credentialId: string): Promise<void> {
	const owner = db
		.select({ email: user.email, emailVerified: user.emailVerified })
		.from(passkeyTable)
		.innerJoin(user, eq(user.id, passkeyTable.userId))
		.where(eq(passkeyTable.credentialID, credentialId))
		.get();
	if (!owner || owner.emailVerified) return;
	await authWithEmail.api.sendVerificationEmail({
		body: { email: owner.email, callbackURL: '/login' }
	});
	throw APIError.from('FORBIDDEN', {
		code: 'EMAIL_NOT_VERIFIED',
		message: messages.EMAIL_NOT_VERIFIED
	});
}

const messages: Record<string, string> = {
	INVALID_EMAIL: 'Enter a valid email address.',
	INVALID_EMAIL_OR_PASSWORD: 'Wrong email or password.',
	USER_ALREADY_EXISTS: 'That email already has an account.',
	USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'That email already has an account.',
	INVALID_PASSWORD: 'Your current password is wrong.',
	PASSWORD_TOO_SHORT: 'Use at least 8 characters for your password.',
	PASSWORD_TOO_LONG: 'Use at most 128 characters for your password.',
	VALIDATION_ERROR: 'Enter a valid email address.',
	EMAIL_NOT_VERIFIED: "Your email address isn't confirmed yet. Open the link we just sent you.",
	INVALID_TOKEN: 'This link has expired or was already used. Ask for a new one.',
	SIGNUP_NEEDS_INVITATION: 'You need an invitation for this email address to sign up.',
	SIGNUP_DOMAIN_NOT_ALLOWED: "Email addresses at that domain can't sign up here.",
	EMAIL_UNCHANGED: 'That is already your email address.',
	EMAIL_DOMAIN_NOT_ALLOWED: "Accounts here can't move to an email address at that domain.",
	INVALID_CODE: 'That code is wrong or has expired. Try the one your app shows now.',
	INVALID_BACKUP_CODE: 'That recovery code is wrong or was already used.',
	INVALID_TWO_FACTOR_COOKIE: 'That took too long. Log in again.',
	TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: 'Too many wrong codes. Log in again.',
	ACCOUNT_TEMPORARILY_LOCKED: 'Too many wrong codes. Try again in 15 minutes.',
	TOTP_ALREADY_ENABLED: 'Two-factor authentication is already on.',
	TOTP_NOT_ENABLED: 'Start setting up two-factor authentication again.',
	TWO_FACTOR_NOT_ENABLED: 'Two-factor authentication is off.'
};

export const messageFor = (code: string | undefined) =>
	messages[code ?? ''] ?? 'Something went wrong. Try again.';

type Problem = { status: number; message: string };

type AuthPath =
	| '/sign-in/email'
	| '/sign-up/email'
	| '/sign-out'
	| '/change-password'
	| '/verify-password'
	| '/request-password-reset'
	| '/reset-password'
	| '/two-factor/enable'
	| '/two-factor/disable'
	| '/two-factor/verify-totp'
	| '/two-factor/verify-backup-code'
	| '/two-factor/generate-backup-codes';

/**
 * Calls a Better Auth endpoint on behalf of a form and applies its cookies.
 * Goes through `auth.handler` because `auth.api` calls skip rate limiting.
 */
export async function requestAuth<Data>(
	event: RequestEvent,
	path: AuthPath,
	body: Record<string, string | boolean> = {},
	extraHeaders: Record<string, string> = {}
): Promise<{ problem: Problem; data?: undefined } | { problem: null; data: Data }> {
	const headers = new Headers(event.request.headers);
	headers.delete('content-length');
	headers.set('content-type', 'application/json');
	for (const [name, value] of Object.entries(extraHeaders)) headers.set(name, value);

	const response = await currentAuth().handler(
		new Request(`${ORIGIN}/api/auth${path}`, {
			method: 'POST',
			headers,
			body: JSON.stringify(body)
		})
	);
	applyCookies(event, response);

	if (response.ok) return { problem: null, data: (await response.json()) as Data };

	const { code } = (await response.json().catch(() => ({}))) as { code?: string };
	const message =
		response.status === 429 && !messages[code ?? '']
			? 'Too many attempts. Wait a minute and try again.'
			: messageFor(code);
	return { problem: { status: response.status, message } };
}

/** The same for endpoints whose answer doesn't matter. Returns what went wrong, if anything. */
export const postAuth = async (...request: Parameters<typeof requestAuth>) =>
	(await requestAuth(...request)).problem;

/** What the browser needs to create a passkey. The caller has to check the password first. */
export async function passkeyOptions(event: RequestEvent) {
	const response = await currentAuth().api.generatePasskeyRegistrationOptions({
		headers: event.request.headers,
		asResponse: true
	});
	if (!response.ok) throw new Error(`Better Auth answered with ${response.status}`);
	applyCookies(event, response);
	return (await response.json()) as PublicKeyCredentialCreationOptionsJSON;
}

function applyCookies(event: RequestEvent, response: Response) {
	const setCookie = response.headers.get('set-cookie');
	if (!setCookie) return;
	for (const [name, cookie] of parseSetCookieHeader(setCookie)) {
		event.cookies.set(name, cookie.value, {
			...toCookieOptions(cookie),
			path: cookie.path || '/'
		});
	}
}
