import { error, redirect } from '@sveltejs/kit';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { member, organization, user } from '#lib/server/db/schema.ts';
import { organizationIcon } from '#lib/server/pictures.ts';

const rank = { viewer: 0, editor: 1, admin: 2 };
export type Role = keyof typeof rank;

export const isRole = (value: string): value is Role => Object.hasOwn(rank, value);

/** Better Auth stores several roles as a comma-separated list. */
const levelOf = (roles: string) =>
	Math.max(...roles.split(',').map((role) => rank[role as Role] ?? 0));

/** The most that someone's roles in an organization make them. */
export const roleOf = (roles: string) =>
	(Object.keys(rank) as Role[]).find((role) => rank[role] === levelOf(roles)) ?? 'viewer';

export const isAdminRole = (roles: string) => levelOf(roles) >= rank.admin;

export function requireUser(locals: App.Locals) {
	if (!locals.user) redirect(303, '/login');
	return locals.user;
}

export function requireInstanceAdmin(locals: App.Locals) {
	const current = requireUser(locals);
	if (!current.isAdmin) error(404, 'Not found');
	return current;
}

export function listOrganizations(email: string) {
	return db
		.select({ id: organization.id, name: organization.name, slug: organization.slug })
		.from(member)
		.innerJoin(organization, eq(organization.id, member.organizationId))
		.innerJoin(user, eq(user.id, member.userId))
		.where(eq(user.email, email.toLowerCase()))
		.orderBy(asc(organization.name))
		.all()
		.map(({ id, ...row }) => ({ ...row, icon: organizationIcon(id) }));
}

/** Where someone lands after signing in: their only organization, or the list. */
export function homePath(email: string): string {
	const organizations = listOrganizations(email);
	return organizations.length === 1 ? `/o/${organizations[0].slug}` : '/o';
}

/**
 * Where logging in leads back to instead of home, going by `next` in the address. Only the page
 * that asks whether an app gets access sends people to log in like that, so nothing else is taken.
 */
export function continuation(url: URL): string | null {
	const next = url.searchParams.get('next');
	return next?.startsWith('/oauth/authorize?') ? next : null;
}

/**
 * Resolves the organization in the URL for the signed-in user. Every load and
 * action under /o/[org] calls this itself, because actions skip layout loads.
 */
export function requireMember(
	{ locals, params }: { locals: App.Locals; params: { org: string } },
	atLeast: Role = 'viewer'
) {
	const current = requireUser(locals);

	const found = db
		.select({
			id: organization.id,
			name: organization.name,
			slug: organization.slug,
			role: member.role
		})
		.from(member)
		.innerJoin(organization, eq(organization.id, member.organizationId))
		.where(and(eq(organization.slug, params.org), eq(member.userId, current.id)))
		.get();
	if (!found) error(404, 'Not found');

	const level = levelOf(found.role);
	if (level < rank[atLeast]) error(403, `Only an ${atLeast} can do this`);

	return { ...found, canEdit: level >= rank.editor, canAdmin: level >= rank.admin };
}
