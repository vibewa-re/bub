import {
	startAuthentication,
	startRegistration,
	WebAuthnError,
	type PublicKeyCredentialCreationOptionsJSON,
	type PublicKeyCredentialRequestOptionsJSON
} from '@simplewebauthn/browser';

/** Something to tell the person, unlike closing the browser's own dialog. */
export class PasskeyError extends Error {}

/**
 * Logs in with a passkey and says whether it worked. With `autofill`, the browser offers passkeys
 * in the email field and this waits until someone picks one, possibly forever. Nobody asked for
 * that, so it only fails out loud once a passkey was picked.
 */
export async function logInWithPasskey({ autofill = false } = {}): Promise<boolean> {
	const picking = call<PublicKeyCredentialRequestOptionsJSON>('generate-authenticate-options').then(
		(optionsJSON) =>
			unlessCancelled(startAuthentication({ optionsJSON, useBrowserAutofill: autofill }))
	);
	const response = await (autofill ? picking.catch(() => null) : picking);
	if (!response) return false;
	await call('verify-authentication', { response });
	return true;
}

/** Creates a passkey with options the server made, and says whether it worked. */
export async function addPasskey(
	optionsJSON: PublicKeyCredentialCreationOptionsJSON,
	name: string
): Promise<boolean> {
	const response = await unlessCancelled(startRegistration({ optionsJSON }));
	if (!response) return false;
	await call('verify-registration', { response, name });
	return true;
}

async function unlessCancelled<Result>(ceremony: Promise<Result>): Promise<Result | null> {
	try {
		return await ceremony;
	} catch (cause) {
		if (cause instanceof WebAuthnError) {
			if (cause.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') {
				throw new PasskeyError('This device already has a passkey for your account.');
			}
			// Aborted because another attempt took over.
			if (cause.code === 'ERROR_CEREMONY_ABORTED') return null;
		}
		// Also what browsers say after a timeout, on purpose.
		if (cause instanceof Error && cause.name === 'NotAllowedError') return null;
		throw new PasskeyError("Your browser couldn't use a passkey here.");
	}
}

const messages: Record<string, string> = {
	PASSKEY_NOT_FOUND: "That passkey doesn't work here anymore. Log in with your password.",
	CHALLENGE_NOT_FOUND: 'That took too long. Try again.',
	EMAIL_NOT_VERIFIED: "Your email address isn't confirmed yet. Open the link we just sent you."
};

async function call<Result>(endpoint: string, body?: Record<string, unknown>): Promise<Result> {
	const response = await fetch(`/api/auth/passkey/${endpoint}`, {
		...(body && {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		})
	});
	if (response.ok) return (await response.json()) as Result;
	const { code } = (await response.json().catch(() => ({}))) as { code?: string };
	throw new PasskeyError(messages[code ?? ''] ?? 'Something went wrong. Try again.');
}
