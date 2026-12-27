/**
 * Creates a link for choosing a new password, for people who can't get one by email. It runs
 * on the server, next to bub: node reset-password.ts <email>
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { findAccount, stop } from './account.ts';

const { DATABASE_URL, ORIGIN } = process.env;
if (!DATABASE_URL || !ORIGIN) stop('Set DATABASE_URL and ORIGIN to the same values bub uses.');

const { db, id, email } = findAccount(DATABASE_URL);

// The same entry Better Auth makes for the links it emails.
const token = randomBytes(24).toString('base64url');
db.prepare('INSERT INTO verification (id, identifier, value, expires_at) VALUES (?, ?, ?, ?)').run(
	randomUUID(),
	`reset-password:${token}`,
	id,
	Date.now() + 60 * 60 * 1000
);

console.log(`Open this link within an hour to choose a new password for ${email}:

${new URL('/reset', ORIGIN).href}?token=${token}`);
