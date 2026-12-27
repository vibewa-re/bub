/** Finds the account a command is for, by the address it was called with. */
import Database from 'better-sqlite3';

export function findAccount(databaseUrl: string) {
	const db = new Database(databaseUrl, { fileMustExist: true });
	const email = process.argv[2]?.trim().toLowerCase();
	const id = db
		.prepare('SELECT id FROM user WHERE email = ?')
		.pluck()
		.get(email ?? '') as string | undefined;
	if (!email || !id) {
		const administrators = db.prepare('SELECT email FROM user WHERE is_admin = 1').pluck().all();
		stop(
			email ? `No account uses ${email}.` : 'Add the email address of the account.',
			`Administrators of this bub: ${administrators.join(', ') || 'none'}`
		);
	}
	return { db, id, email };
}

export function stop(...lines: string[]): never {
	console.error(lines.join('\n'));
	process.exit(1);
}
