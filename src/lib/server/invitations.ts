import { and, eq, gt } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { invitation, organization } from '#lib/server/db/schema.ts';

/** Where the link in a verification email ends up. The login page forwards whoever is signed in. */
export const afterVerification = (invite: { id: string } | null) =>
	invite ? `/login?invite=${invite.id}` : '/login';

/** Finds an invitation that can still be accepted. Its id is the secret in the link. */
export function findInvitation(id: string | null) {
	if (!id) return null;
	return (
		db
			.select({
				id: invitation.id,
				email: invitation.email,
				role: invitation.role,
				organization: organization.name,
				slug: organization.slug
			})
			.from(invitation)
			.innerJoin(organization, eq(organization.id, invitation.organizationId))
			.where(
				and(
					eq(invitation.id, id),
					eq(invitation.status, 'pending'),
					gt(invitation.expiresAt, new Date())
				)
			)
			.get() ?? null
	);
}
