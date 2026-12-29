import { eq, inArray } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { session, user } from '#lib/server/db/schema.ts';
import { seal, unseal } from '#lib/server/sealed.ts';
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

const NAME = 'Email settings';
export const getEmailConfig = () => unseal<EmailConfig>(getSettings().email, NAME);
export const getPendingEmail = () => unseal<PendingEmail>(getSettings().emailPending, NAME);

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
