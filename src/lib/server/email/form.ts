import type { EmailConfig } from './config';
import { text } from '#lib/server/form.ts';
import { parseHostname } from '#lib/server/hostname.ts';

/**
 * Reads the settings form. Saved secrets never reach the browser, so an empty secret
 * field keeps the one in `saved`, unless it would then be sent to a different server.
 */
export function readEmailForm(
	data: FormData,
	saved: EmailConfig | null
): { config: EmailConfig } | { message: string } {
	const field = (name: string) => text(data, name).trim();

	const from = { fromName: field('fromName'), fromAddress: field('fromAddress') };
	if (!from.fromName) return { message: 'Enter a sender name.' };
	if (!/^[^\s@<>",;]+@[^\s@<>",;]+$/.test(from.fromAddress)) {
		return { message: 'Enter a valid sender address.' };
	}

	switch (field('provider')) {
		case 'smtp': {
			const host = parseHostname(field('host'));
			const port = Number(field('port'));
			const security = field('security');
			const username = field('username');
			if (!host) return { message: 'Enter the server, such as smtp.example.com.' };
			if (!Number.isInteger(port) || port < 1 || port > 65535) {
				return { message: 'Enter a port between 1 and 65535.' };
			}
			if (security !== 'starttls' && security !== 'tls' && security !== 'none') {
				return { message: 'Choose an encryption.' };
			}

			const sameServer = saved?.provider === 'smtp' && saved.host === host && saved.port === port;
			const password = username && (text(data, 'password') || (sameServer ? saved.password : ''));
			if (username && !password) return { message: 'Enter the password.' };
			return { config: { ...from, provider: 'smtp', host, port, security, username, password } };
		}
		case 'resend': {
			const apiKey = field('apiKey') || (saved?.provider === 'resend' ? saved.apiKey : '');
			if (!apiKey) return { message: 'Enter the API key.' };
			return { config: { ...from, provider: 'resend', apiKey } };
		}
		case 'ses': {
			const region = field('region');
			const accessKeyId = field('accessKeyId');
			// The region becomes part of the hostname the request is sent to.
			if (!/^[a-z]{2}(-[a-z]+)+-\d+$/.test(region)) {
				return { message: 'Enter an AWS region, such as eu-west-1.' };
			}
			if (!accessKeyId) return { message: 'Enter the access key ID.' };
			const sameKey = saved?.provider === 'ses' && saved.accessKeyId === accessKeyId;
			const secretAccessKey = field('secretAccessKey') || (sameKey ? saved.secretAccessKey : '');
			if (!secretAccessKey) return { message: 'Enter the secret access key.' };
			return { config: { ...from, provider: 'ses', region, accessKeyId, secretAccessKey } };
		}
		default:
			return { message: 'Choose how to send email.' };
	}
}

/** The saved settings as the form may show them. */
export function withoutSecrets(config: EmailConfig) {
	switch (config.provider) {
		case 'smtp':
			return { ...config, password: undefined };
		case 'resend':
			return { ...config, apiKey: undefined };
		case 'ses':
			return { ...config, secretAccessKey: undefined };
	}
}
