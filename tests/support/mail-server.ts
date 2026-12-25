import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { SMTPServer } from 'smtp-server';
import { vi } from 'vitest';

export type Mail = { to: string; content: string };

export const MAIL_LOGIN = { username: 'bub', password: 'mail-server-password' };

/** An SMTP server that keeps what it receives, and what clients log in with. */
export async function startMailServer() {
	const mails: Mail[] = [];
	const passwords: string[] = [];

	const server = new SMTPServer({
		allowInsecureAuth: true,
		disabledCommands: ['STARTTLS'],
		disableReverseLookup: true,
		onAuth({ username, password }, _session, done) {
			passwords.push(password ?? '');
			if (username === MAIL_LOGIN.username && password === MAIL_LOGIN.password) {
				done(null, { user: username });
			} else {
				done(new Error('Wrong username or password'));
			}
		},
		onData(stream, session, done) {
			const chunks: Buffer[] = [];
			stream.on('data', (chunk: Buffer) => chunks.push(chunk));
			stream.on('end', () => {
				const to = session.envelope.rcptTo.map(({ address }) => address).join();
				mails.push({ to, content: decode(Buffer.concat(chunks).toString()) });
				done();
			});
		}
	});
	server.listen(0, '127.0.0.1');
	await once(server.server, 'listening');

	return {
		port: (server.server.address() as AddressInfo).port,
		mails,
		passwords,

		/** Waits for a mail to `to` containing `pattern`, and returns what the pattern captured. */
		find(to: string, pattern: RegExp): Promise<string> {
			return vi.waitFor(
				() => {
					const match = mails
						.filter((mail) => mail.to === to)
						.map((mail) => pattern.exec(mail.content))
						.findLast((found) => found !== null);
					if (!match) throw new Error(`No mail to ${to} matching ${pattern}`);
					return match[1];
				},
				{ timeout: 5_000 }
			);
		},

		stop: () => new Promise<void>((resolve) => server.close(resolve))
	};
}

/** Undoes quoted-printable, which wraps long links. */
function decode(content: string): string {
	return content
		.replace(/=\r?\n/g, '')
		.replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}
