import { and, eq, gt } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { invitation } from '#lib/server/db/schema.ts';
import { isEmailOn } from './config';
import { sendEmail } from './deliver';
import { invitationMessage } from './messages';

const HOURLY_LIMIT = 30;

/** Emails a new invitation if possible. The link works either way, so problems are only reported. */
export async function emailInvitation(
	organization: { id: string; name: string },
	inviter: { id: string; name: string },
	email: string
): Promise<string> {
	const manual = 'Copy the link below and send it yourself.';
	if (!isEmailOn()) return `Invitation created. ${manual}`;

	// Anyone who may create organizations can invite, so keep this from sending spam.
	const recent = await db.$count(
		invitation,
		and(
			eq(invitation.inviterId, inviter.id),
			gt(invitation.createdAt, new Date(Date.now() - 60 * 60 * 1000))
		)
	);
	if (recent > HOURLY_LIMIT) return `Invitation created, but you've sent a lot of them. ${manual}`;

	const created = db
		.select({ id: invitation.id, email: invitation.email, role: invitation.role })
		.from(invitation)
		.where(
			and(
				eq(invitation.organizationId, organization.id),
				eq(invitation.email, email.toLowerCase()),
				eq(invitation.status, 'pending')
			)
		)
		.get();
	if (!created) throw new Error('The invitation disappeared before it was sent.');

	try {
		await sendEmail(
			invitationMessage(created.email, {
				id: created.id,
				role: created.role ?? 'viewer',
				organization: organization.name,
				inviter: inviter.name
			})
		);
		return `Invitation sent to ${created.email}.`;
	} catch (cause) {
		console.error('Could not send an invitation:', cause);
		return `Invitation created, but the email couldn't be sent. ${manual}`;
	}
}
