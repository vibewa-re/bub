import { once } from 'node:events';
import { connect, type Socket } from 'node:net';
import { AwsClient } from 'aws4fetch';
import { createTransport } from 'nodemailer';
import { getEmailConfig, type EmailConfig } from './config';

export type Email = { to: string; subject: string; text: string; html: string };

/** Sends through the active provider and throws when it refuses. */
export async function sendEmail(email: Email) {
	const config = await getEmailConfig();
	if (!config) throw new Error('Email is not set up.');
	await deliver(config, email);
}

/** For messages nobody waits on, so response times don't reveal whether an account exists. */
export function sendEmailInBackground(email: Email) {
	sendEmail(email).catch((cause: unknown) => {
		console.error(`Could not send "${email.subject}":`, cause);
	});
}

export async function deliver(config: EmailConfig, email: Email) {
	switch (config.provider) {
		case 'smtp':
			return deliverBySmtp(config, email);
		case 'resend':
			return post(fetch, 'https://api.resend.com/emails', {
				headers: { authorization: `Bearer ${config.apiKey}` },
				body: JSON.stringify({ from: mailbox(config), ...email })
			});
		case 'ses': {
			const aws = new AwsClient({
				accessKeyId: config.accessKeyId,
				secretAccessKey: config.secretAccessKey,
				region: config.region,
				service: 'ses',
				retries: 0
			});
			const content = (data: string) => ({ Data: data, Charset: 'UTF-8' });
			return post(
				(url, init) => aws.fetch(url, init),
				`https://email.${config.region}.amazonaws.com/v2/email/outbound-emails`,
				{
					body: JSON.stringify({
						FromEmailAddress: mailbox(config),
						Destination: { ToAddresses: [email.to] },
						Content: {
							Simple: {
								Subject: content(email.subject),
								Body: { Text: content(email.text), Html: content(email.html) }
							}
						}
					})
				}
			);
		}
	}
}

async function deliverBySmtp(config: EmailConfig & { provider: 'smtp' }, email: Email) {
	const transport = createTransport({
		connection: await connectTo(config.host, config.port),
		host: config.host,
		port: config.port,
		secure: config.security === 'tls',
		requireTLS: config.security === 'starttls',
		ignoreTLS: config.security === 'none',
		auth: config.username ? { user: config.username, pass: config.password } : undefined,
		greetingTimeout: 10_000,
		socketTimeout: 20_000
	});
	try {
		await transport.sendMail({
			from: { name: config.fromName, address: config.fromAddress },
			...email
		});
	} finally {
		transport.close();
	}
}

/**
 * Nodemailer's own lookup asks DNS servers before the system, which can time out for names
 * like `localhost` or those in the hosts file.
 */
async function connectTo(host: string, port: number): Promise<Socket> {
	const socket = connect({ host, port });
	const deadline = AbortSignal.timeout(10_000);
	try {
		await once(socket, 'connect', { signal: deadline });
		return socket;
	} catch (cause) {
		socket.destroy();
		const reason = deadline.aborted ? 'timed out' : (cause as NodeJS.ErrnoException).code;
		throw new Error(`Can't connect to ${host} on port ${port} (${reason}).`, { cause });
	}
}

async function post(
	send: (url: string, init: RequestInit) => Promise<Response>,
	url: string,
	init: { headers?: Record<string, string>; body: string }
) {
	const response = await send(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...init.headers },
		body: init.body,
		signal: AbortSignal.timeout(15_000)
	}).catch((cause: unknown) => {
		throw new Error(`Can't reach ${new URL(url).hostname}.`, { cause });
	});
	if (response.ok) return;

	const problem = (await response.json().catch(() => ({}))) as {
		message?: string;
		Message?: string;
	};
	throw new Error(
		problem.message ?? problem.Message ?? `The provider answered ${response.status}.`
	);
}

/** Mail headers are ASCII, so other characters in the name need an encoded word. */
function mailbox({ fromName, fromAddress }: EmailConfig): string {
	const name = /^[\x20-\x7e]*$/.test(fromName)
		? `"${fromName.replace(/["\\]/g, '\\$&')}"`
		: `=?UTF-8?B?${Buffer.from(fromName).toString('base64')}?=`;
	return `${name} <${fromAddress}>`;
}
