import { and, asc, eq, ne, or } from 'drizzle-orm';
import { isAdminRole } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { member, organization, user, verification } from '#lib/server/db/schema.ts';
import { slotOf } from '#lib/server/email-change.ts';

/** What would be left without anyone in charge if this account disappeared. */
export function deletionBlockers(userId: string) {
	const isAdmin = db
		.select({ id: user.id })
		.from(user)
		.where(and(eq(user.id, userId), eq(user.isAdmin, true)))
		.get();
	const otherAdmin = db
		.select({ id: user.id })
		.from(user)
		.where(and(ne(user.id, userId), eq(user.isAdmin, true)))
		.get();

	const organizations = db
		.select({
			id: organization.id,
			name: organization.name,
			slug: organization.slug,
			role: member.role
		})
		.from(member)
		.innerJoin(organization, eq(organization.id, member.organizationId))
		.where(eq(member.userId, userId))
		.orderBy(asc(organization.name))
		.all()
		.filter(({ id, role }) => isAdminRole(role) && !hasOtherAdmin(id, userId))
		.map(({ name, slug }) => ({ name, slug }));

	return { instance: isAdmin !== undefined && otherAdmin === undefined, organizations };
}

const hasOtherAdmin = (organizationId: string, userId: string) =>
	db
		.select({ role: member.role })
		.from(member)
		.where(and(eq(member.organizationId, organizationId), ne(member.userId, userId)))
		.all()
		.some(({ role }) => isAdminRole(role));

/**
 * Deletes an account, unless that would leave something without an admin. Sessions, memberships
 * and the invitations the person sent go with it, through the foreign keys. The caller has to
 * check the password first.
 */
export function deleteAccount(userId: string): boolean {
	return db.transaction(() => {
		const blockers = deletionBlockers(userId);
		if (blockers.instance || blockers.organizations.length > 0) return false;

		// Links for resetting the password or changing the address have no foreign key.
		db.delete(verification)
			.where(or(eq(verification.identifier, slotOf(userId)), eq(verification.value, userId)))
			.run();
		db.delete(user).where(eq(user.id, userId)).run();
		return true;
	});
}
