import { randomBytes } from 'node:crypto';
import { and, eq, gt, or } from 'drizzle-orm';
import * as z from 'zod';
import { db } from '#lib/server/db/index.ts';
import { user, verification } from '#lib/server/db/schema.ts';
import { isEmailOn } from '#lib/server/email/config.ts';
import { sendEmailInBackground } from '#lib/server/email/deliver.ts';
import {
	emailChangeMessage,
	emailChangeNotice,
	existingAccountMessage
} from '#lib/server/email/messages.ts';
import { emailChangeRefusal } from '#lib/server/signup.ts';

const LIFETIME = 60 * 60 * 1000;

/** Everyone has one slot, so asking again replaces the link sent before. */
export const slotOf = (userId: string) => `change-email:${userId}`;

/**
 * Changes the address of an account, or sends a link that does when email is on. The caller
 * has to check the password first: whoever holds the address can reset it.
 */
export function changeEmail(
	current: { id: string; email: string },
	input: string
): { refusal: string } | { sentTo: string } | { changed: true } {
	const email = input.trim().toLowerCase();
	// Logging in applies the same check, so anything else would lock people out.
	if (!z.email().safeParse(email).success) return { refusal: 'INVALID_EMAIL' };
	if (email === current.email) return { refusal: 'EMAIL_UNCHANGED' };
	const refusal = emailChangeRefusal(current.email, email);
	if (refusal) return { refusal };

	const taken = isTaken(email);
	if (!isEmailOn()) {
		if (taken) return { refusal: 'USER_ALREADY_EXISTS' };
		db.transaction(() => setEmail(current.id, email, false));
		return { changed: true };
	}

	if (taken) {
		// Only the owner of the address learns that it has an account, as when signing up.
		sendEmailInBackground(existingAccountMessage(email));
		return { sentTo: email };
	}

	const token = randomBytes(32).toString('base64url');
	const identifier = slotOf(current.id);
	db.transaction(() => {
		db.delete(verification).where(eq(verification.identifier, identifier)).run();
		db.insert(verification)
			.values({
				id: crypto.randomUUID(),
				identifier,
				value: JSON.stringify({ token, email }),
				expiresAt: new Date(Date.now() + LIFETIME)
			})
			.run();
	});
	sendEmailInBackground(emailChangeMessage(email, token));
	sendEmailInBackground(emailChangeNotice(current.email, email));
	return { sentTo: email };
}

/**
 * Applies the change a link was sent for. It takes a session as well as the link, so changing
 * the password, which ends the other sessions, also stops a change someone else asked for.
 */
export function confirmEmailChange(userId: string, token: string): boolean {
	return db.transaction(() => {
		const pending = db
			.select({ value: verification.value })
			.from(verification)
			.where(
				and(eq(verification.identifier, slotOf(userId)), gt(verification.expiresAt, new Date()))
			)
			.get();
		if (!pending) return false;

		const expected = JSON.parse(pending.value) as { token: string; email: string };
		if (token !== expected.token || isTaken(expected.email)) return false;
		setEmail(userId, expected.email, true);
		return true;
	});
}

const isTaken = (email: string) =>
	db.select({ id: user.id }).from(user).where(eq(user.email, email)).get() !== undefined;

function setEmail(userId: string, email: string, emailVerified: boolean) {
	db.update(user).set({ email, emailVerified }).where(eq(user.id, userId)).run();
	// Better Auth stores the account as the value of password reset links. Those went to the
	// old address, which may be the reason for changing it.
	db.delete(verification)
		.where(or(eq(verification.identifier, slotOf(userId)), eq(verification.value, userId)))
		.run();
}
