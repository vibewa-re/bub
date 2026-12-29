import { fail } from '@sveltejs/kit';
import { and, asc, eq, gt } from 'drizzle-orm';
import { isRole, requireMember, requireUser } from '#lib/server/access.ts';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { invitation, member, user } from '#lib/server/db/schema.ts';
import { isEmailOn } from '#lib/server/email/config.ts';
import { emailInvitation } from '#lib/server/email/invite.ts';
import { text } from '#lib/server/form.ts';
import { avatarUrl } from '#lib/server/pictures.ts';
import { paginate } from '#lib/server/paging.ts';
import { refusalAsFailure } from '#lib/server/refusal.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const org = requireMember(event);
	const paging = paginate(event.url, await db.$count(member, eq(member.organizationId, org.id)));

	const members = db
		.select({
			id: member.id,
			userId: user.id,
			name: user.name,
			email: user.email,
			role: member.role
		})
		.from(member)
		.innerJoin(user, eq(user.id, member.userId))
		.where(eq(member.organizationId, org.id))
		.orderBy(asc(user.name), asc(member.id))
		.limit(paging.limit)
		.offset(paging.offset)
		.all()
		.map(({ userId, ...row }) => ({
			...row,
			avatar: avatarUrl(userId),
			isSelf: userId === event.locals.user?.id
		}));

	// The id is all it takes to open an invitation, so only admins get to see it.
	const invitations = org.canAdmin
		? db
				.select({ id: invitation.id, email: invitation.email, role: invitation.role })
				.from(invitation)
				.where(
					and(
						eq(invitation.organizationId, org.id),
						eq(invitation.status, 'pending'),
						gt(invitation.expiresAt, new Date())
					)
				)
				.orderBy(asc(invitation.email))
				.all()
		: [];

	return { members, paging, invitations, emailOn: isEmailOn() };
};

export const actions: Actions = {
	invite: async (event) => {
		const org = requireMember(event, 'admin');
		const data = await event.request.formData();
		const role = text(data, 'role');
		if (!isRole(role)) return fail(400, { message: 'Choose a role.' });

		const email = text(data, 'email').trim();
		const refused = await refusalAsFailure(
			auth.api.createInvitation({
				headers: event.request.headers,
				body: { email, role, organizationId: org.id }
			})
		);
		if (refused) return refused;
		return { notice: await emailInvitation(org, requireUser(event.locals), email) };
	},
	cancel: async (event) => {
		requireMember(event, 'admin');
		const data = await event.request.formData();
		return refusalAsFailure(
			auth.api.cancelInvitation({
				headers: event.request.headers,
				body: { invitationId: text(data, 'invitation') }
			})
		);
	},
	role: async (event) => {
		const org = requireMember(event, 'admin');
		const data = await event.request.formData();
		const role = text(data, 'role');
		if (!isRole(role)) return fail(400, { message: 'Choose a role.' });

		return refusalAsFailure(
			auth.api.updateMemberRole({
				headers: event.request.headers,
				body: { memberId: text(data, 'member'), role, organizationId: org.id }
			})
		);
	},
	remove: async (event) => {
		const org = requireMember(event, 'admin');
		const data = await event.request.formData();
		return refusalAsFailure(
			auth.api.removeMember({
				headers: event.request.headers,
				body: { memberIdOrEmail: text(data, 'member'), organizationId: org.id }
			})
		);
	}
};
