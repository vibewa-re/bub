import { ORIGIN } from '$app/env/private';
import type { Email } from './deliver';

export const testMessage = (to: string, code: string) =>
	compose(to, `${code} is your bub code`, [
		`Enter ${code} in the email settings to turn email on.`
	]);

export const verificationMessage = (to: string, url: string) =>
	compose(
		to,
		'Confirm your email address',
		['Open this link within an hour to confirm your address and log in.'],
		{ label: 'Confirm address', url },
		"If you didn't sign up, ignore this message and don't open the link."
	);

export const existingAccountMessage = (to: string) =>
	compose(
		to,
		'You already have an account',
		['Someone, probably you, tried to use this address for an account. It already has one.'],
		{ label: 'Log in', url: `${ORIGIN}/login` }
	);

export const emailChangeMessage = (to: string, token: string) =>
	compose(
		to,
		'Confirm your new email address',
		['Open this link within an hour, while logged in to bub, to use this address from now on.'],
		{
			label: 'Confirm address',
			url: `${ORIGIN}/account/confirm-email?token=${encodeURIComponent(token)}`
		},
		"If you didn't ask for this, ignore this message."
	);

export const emailChangeNotice = (to: string, newAddress: string) =>
	compose(
		to,
		'Your email address is about to change',
		[
			`Someone, probably you, asked to change the address of your account to ${newAddress}. This happens once they open the link we sent there.`,
			"If it wasn't you, change your password now. That stops the change and logs out everyone else."
		],
		{ label: 'Change password', url: `${ORIGIN}/account` }
	);

export const passwordResetMessage = (to: string, token: string) =>
	compose(
		to,
		'Reset your password',
		['Open this link within an hour to choose a new password.'],
		{ label: 'Choose a new password', url: `${ORIGIN}/reset?token=${encodeURIComponent(token)}` },
		"If you didn't ask for this, ignore this message. Your password stays the same."
	);

export const invitationMessage = (
	to: string,
	invitation: { id: string; role: string; organization: string; inviter: string }
) =>
	compose(
		to,
		`Join ${invitation.organization}`,
		[
			`${invitation.inviter} invited you to join ${invitation.organization} as ${
				invitation.role === 'viewer' ? 'a' : 'an'
			} ${invitation.role}. The link works for 7 days.`
		],
		{ label: 'Open invitation', url: `${ORIGIN}/invite/${invitation.id}` }
	);

export const webhookDisabledMessage = (
	to: string,
	webhook: { id: string; name: string; url: string; organization: string; slug: string }
) =>
	compose(
		to,
		`Webhook ${webhook.name} was turned off`,
		[
			`The last events that bub sent to ${webhook.url} for ${webhook.organization} never arrived, so it stopped sending any. Once the address works again, turn the webhook back on.`
		],
		{
			label: 'Open webhook',
			url: `${ORIGIN}/o/${webhook.slug}/settings/webhooks/${webhook.id}`
		}
	);

function compose(
	to: string,
	subject: string,
	paragraphs: string[],
	action?: { label: string; url: string },
	footer?: string
): Email {
	const text = [...paragraphs, action?.url, footer].filter(Boolean).join('\n\n');
	const paragraph = (content: string) => `<p style="margin:0 0 20px">${content}</p>`;
	const html = [
		'<!doctype html><html lang="en"><meta charset="utf-8">',
		'<body style="margin:0;padding:32px 20px;font:16px/1.5 system-ui,sans-serif;color:#0b0b3b">',
		'<div style="max-width:480px">',
		`<h1 style="margin:0 0 20px;font-size:24px;line-height:1.2">${escape(subject)}</h1>`,
		...paragraphs.map((content) => paragraph(escape(content))),
		action &&
			paragraph(
				`<a href="${escape(action.url)}" style="display:inline-block;padding:12px 24px;border-radius:8px;font-weight:700;text-decoration:none;color:#ffffff;background:#1010e8">${escape(action.label)}</a>`
			),
		footer && paragraph(escape(footer)),
		'</div></body></html>'
	]
		.filter(Boolean)
		.join('');
	return { to, subject, text, html };
}

function escape(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}
