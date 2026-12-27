/**
 * Turns off two-factor authentication for people who lost both their authenticator app and their
 * recovery codes. It runs on the server, next to bub: node disable-two-factor.ts <email>
 */
import { findAccount, stop } from './account.ts';

const { DATABASE_URL } = process.env;
if (!DATABASE_URL) stop('Set DATABASE_URL to the same value bub uses.');

const { db, id, email } = findAccount(DATABASE_URL);

const wasOn = db.transaction(() => {
	db.prepare('DELETE FROM two_factor WHERE user_id = ?').run(id);
	return db
		.prepare('UPDATE user SET two_factor_enabled = 0 WHERE id = ? AND two_factor_enabled = 1')
		.run(id).changes;
})();

console.log(
	wasOn
		? `Two-factor authentication is off for ${email}. The password is enough to log in now.`
		: `Two-factor authentication was already off for ${email}.`
);
