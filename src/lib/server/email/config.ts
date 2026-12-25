import { eq, inArray } from 'drizzle-orm';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { BETTER_AUTH_SECRET } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { session, user } from '#lib/server/db/schema.ts';
import { getSettings, saveSettings } from '#lib/server/settings.ts';

export type EmailConfig = { fromName: string; fromAddress: string } & (
	| {
			provider: 'smtp';
			host: string;
			port: number;
			security: 'starttls' | 'tls' | 'none';
			username: string;
			password: string;
	  }
	| { provider: 'resend'; apiKey: string }
	| { provider: 'ses'; region: string; accessKeyId: string; secretAccessKey: string }
);

/** Settings that only take effect once `userId` enters the code sent to `sentTo`. */
export type PendingEmail = { config: EmailConfig; code: string; userId: string; sentTo: string };

export const isEmailOn = () => getSettings().email !== null;

const seal = (value: EmailConfig | PendingEmail) =>
	symmetricEncrypt({ key: BETTER_AUTH_SECRET, data: JSON.stringify(value) });

/** Null when nothing is stored, or when BETTER_AUTH_SECRET changed since it was. */
async function open<T>(sealed: string | null): Promise<T | null> {
	if (sealed === null) return null;
	try {
		return JSON.parse(await symmetricDecrypt({ key: BETTER_AUTH_SECRET, data: sealed })) as T;
	} catch (cause) {
		console.error('Email settings cannot be decrypted; set them up again.', cause);
		return null;
	}
}

export const getEmailConfig = () => open<EmailConfig>(getSettings().email);
export const getPendingEmail = () => open<PendingEmail>(getSettings().emailPending);

export async function setPendingEmail(pending: PendingEmail | null) {
	saveSettings({ emailPending: pending && (await seal(pending)) });
}

export async function activateEmail({ config, userId, sentTo }: PendingEmail) {
	const email = await seal(config);
	db.transaction(() => {
		saveSettings({ email, emailPending: null });
		const owner = db.select({ email: user.email }).from(user).where(eq(user.id, userId)).get();
		if (owner?.email === sentTo) {
			db.update(user).set({ emailVerified: true }).where(eq(user.id, userId)).run();
		}
		// Sessions from before would let unconfirmed addresses stay signed in for good.
		const unverified = db.select({ id: user.id }).from(user).where(eq(user.emailVerified, false));
		db.delete(session).where(inArray(session.userId, unverified)).run();
	});
}

export function turnEmailOff() {
	saveSettings({ email: null, emailPending: null });
}
