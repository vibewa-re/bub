import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { BETTER_AUTH_SECRET } from '$app/env/private';

/** Encrypts settings that hold credentials, to store them. */
export const seal = (value: object) =>
	symmetricEncrypt({ key: BETTER_AUTH_SECRET, data: JSON.stringify(value) });

/** Null when nothing is stored, or when BETTER_AUTH_SECRET changed since it was. */
export async function unseal<T>(sealed: string | null, name: string): Promise<T | null> {
	if (sealed === null) return null;
	try {
		return JSON.parse(await symmetricDecrypt({ key: BETTER_AUTH_SECRET, data: sealed })) as T;
	} catch (cause) {
		console.error(`${name} cannot be decrypted; set them up again.`, cause);
		return null;
	}
}
