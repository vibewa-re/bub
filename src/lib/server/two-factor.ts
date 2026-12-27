import { and, desc, eq } from 'drizzle-orm';
import { renderSVG } from 'uqr';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { passkey } from '#lib/server/db/schema.ts';

/** The recovery codes that still work: none if BETTER_AUTH_SECRET, which encrypts them, changed. */
export async function recoveryCodes(userId: string): Promise<string[]> {
	try {
		return (await auth.api.viewBackupCodes({ body: { userId } })).backupCodes;
	} catch {
		return [];
	}
}

/** What to show for adding an account to an authenticator app: a QR code, or a key to type in. */
export const authenticatorSetup = (uri: string) => ({
	qrCode: `data:image/svg+xml,${encodeURIComponent(renderSVG(uri, { border: 4 }))}`,
	key: new URL(uri).searchParams.get('secret') ?? ''
});

export const listPasskeys = (userId: string) =>
	db
		.select({ id: passkey.id, name: passkey.name, createdAt: passkey.createdAt })
		.from(passkey)
		.where(eq(passkey.userId, userId))
		.orderBy(desc(passkey.createdAt))
		.all();

export function removePasskey(userId: string, id: string) {
	db.delete(passkey)
		.where(and(eq(passkey.id, id), eq(passkey.userId, userId)))
		.run();
}
