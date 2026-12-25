/**
 * Creates a link for choosing a new password, for people who can't get one by email. It runs
 * on the server, next to bub: node reset-password.ts <email>
 */
import { randomBytes, randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';

const { DATABASE_URL, ORIGIN } = process.env;
if (!DATABASE_URL || !ORIGIN) stop('Set DATABASE_URL and ORIGIN to the same values bub uses.');

const db = new Database(DATABASE_URL, { fileMustExist: true });
const email = process.argv[2]?.trim().toLowerCase();
const id = db
	.prepare('SELECT id FROM user WHERE email = ?')
	.pluck()
	.get(email ?? '');
if (!id) {
	const administrators = db.prepare('SELECT email FROM user WHERE is_admin = 1').pluck().all();
	stop(
		email ? `No account uses ${email}.` : 'Add the email address of the account.',
		`Administrators of this bub: ${administrators.join(', ') || 'none'}`
	);
}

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

function stop(...lines: string[]): never {
	console.error(lines.join('\n'));
	process.exit(1);
}
