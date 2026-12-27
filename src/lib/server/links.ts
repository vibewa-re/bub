import { hashPassword } from 'better-auth/crypto';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { domain, link, linkPath, user } from '#lib/server/db/schema.ts';
import type { Creator, LinkState } from '#lib/link-options.ts';
import { text } from '#lib/server/form.ts';
import { avatarUrl } from '#lib/server/gravatar.ts';

/** Returns the absolute http(s) URL, or null when the input is not one. */
export function parseWebUrl(input: string): string | null {
	const url = URL.parse(input.trim());
	return url && (url.protocol === 'https:' || url.protocol === 'http:') ? url.href : null;
}

const MAX_PASSWORD_LENGTH = 128;

export const trimSlashes = (path: string) => path.replace(/^\/+|\/+$/g, '');

function parsePath(input: string): string | null {
	const path = trimSlashes(input);
	const invalid =
		path.length > 255 ||
		/[\s?#%\\]/.test(path) ||
		path.split('/').some((part) => part === '.' || part === '..');
	return invalid ? null : path;
}

const optional = (data: FormData, name: string) => (data.has(name) ? text(data, name) : null);

/** Reads a moment as browsers write it in JSON, or returns null when the input is not one. */
function parseMoment(input: string): Date | null {
	const isMoment = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z$/.test(input);
	const moment = new Date(input);
	return isMoment && !Number.isNaN(moment.getTime()) ? moment : null;
}

export function readLinkForm(data: FormData) {
	return {
		destination: text(data, 'destination').trim(),
		indexable: data.has('indexable'),
		// Options that are off don't send their field.
		password: optional(data, 'password'),
		maxUses: optional(data, 'maxUses')?.trim() ?? null,
		startsAt: optional(data, 'startsAt'),
		expiresAt: optional(data, 'expiresAt'),
		expiredUrl: text(data, 'expiredUrl').trim(),
		paths: data
			.getAll('path')
			.filter((path) => typeof path === 'string')
			.map((path) => path.trim())
	};
}

/**
 * Creates a link in the name of `userId`, or replaces the settings and paths of an existing one.
 * An existing password stays if the field for a new one is empty.
 */
export async function saveLink(
	domainId: string,
	target: { linkId: string } | { userId: string },
	form: ReturnType<typeof readLinkForm>
): Promise<{ message: string; status?: 404 } | null> {
	let linkId = 'linkId' in target ? target.linkId : null;

	const destination = parseWebUrl(form.destination);
	if (!destination) return { message: 'Enter a destination that starts with http:// or https://.' };

	if (!form.paths[0]) return { message: 'Enter a path, or / for the domain itself.' };
	const paths = new Set<string>();
	for (const input of form.paths) {
		if (!input) continue;
		const path = parsePath(input);
		if (path === null) return { message: `${input} can't be used as a path.` };
		paths.add(path);
	}

	if (form.password === '' && !(linkId && hasPassword(linkId))) {
		return { message: 'Enter a password for the link.' };
	}
	if (form.password && form.password.length > MAX_PASSWORD_LENGTH) {
		return { message: `Use at most ${MAX_PASSWORD_LENGTH} characters for the password.` };
	}

	const maxUses = form.maxUses === null ? null : Number(form.maxUses);
	if (maxUses !== null && !(Number.isSafeInteger(maxUses) && maxUses >= 1)) {
		return { message: 'Enter a use limit of 1 or more.' };
	}

	const startsAt = form.startsAt === null ? null : parseMoment(form.startsAt);
	if (form.startsAt !== null && !startsAt) return { message: 'Enter when the link starts.' };
	const expiresAt = form.expiresAt === null ? null : parseMoment(form.expiresAt);
	if (form.expiresAt !== null && !expiresAt) return { message: 'Enter when the link expires.' };
	if (startsAt && expiresAt && startsAt >= expiresAt) {
		return { message: 'The link has to start before it expires.' };
	}

	// Without an end, there is nothing for it to follow.
	const ends = maxUses !== null || expiresAt !== null;
	const expiredUrl = ends && form.expiredUrl ? parseWebUrl(form.expiredUrl) : null;
	if (ends && form.expiredUrl && !expiredUrl) {
		return { message: 'Enter an expiration URL that starts with http:// or https://.' };
	}

	const settings = {
		destination,
		indexable: form.indexable,
		maxUses,
		startsAt,
		expiresAt,
		expiredUrl,
		// Left out to keep the current one.
		...(form.password !== '' && { password: form.password && (await hashPassword(form.password)) })
	};

	return db.transaction((tx) => {
		// Hashing a password takes a moment, in which someone else may have deleted either.
		const exists = linkId
			? tx.select({ id: link.id }).from(link).where(eq(link.id, linkId)).get()
			: tx.select({ id: domain.id }).from(domain).where(eq(domain.id, domainId)).get();
		if (!exists) {
			return { status: 404, message: `This ${linkId ? 'link' : 'domain'} was not found.` };
		}

		const taken = tx
			.select({ path: linkPath.path })
			.from(linkPath)
			.where(
				and(
					eq(linkPath.domainId, domainId),
					inArray(linkPath.path, [...paths]),
					linkId ? ne(linkPath.linkId, linkId) : undefined
				)
			)
			.get();
		if (taken) return { message: `/${taken.path} already belongs to another link.` };

		if (linkId) {
			tx.update(link)
				// A limit that is turned on again starts counting from zero.
				.set({ ...settings, uses: maxUses === null ? 0 : sql`${link.uses}` })
				.where(eq(link.id, linkId))
				.run();
			tx.delete(linkPath).where(eq(linkPath.linkId, linkId)).run();
		} else {
			linkId = tx
				.insert(link)
				.values({ domainId, createdBy: 'userId' in target ? target.userId : null, ...settings })
				.returning({ id: link.id })
				.get().id;
		}

		tx.insert(linkPath)
			.values([...paths].map((path, position) => ({ domainId, linkId: linkId!, path, position })))
			.run();
		return null;
	});
}

const hasPassword = (linkId: string) =>
	db.select({ password: link.password }).from(link).where(eq(link.id, linkId)).get()?.password !=
	null;

/** What everyone in the organization may know about a link's options, unlike the password's hash. */
export const linkOptions = {
	indexable: link.indexable,
	hasPassword: sql<boolean>`${link.password} is not null`.mapWith(Boolean),
	maxUses: link.maxUses,
	uses: link.uses,
	startsAt: link.startsAt,
	expiresAt: link.expiresAt,
	expiredUrl: link.expiredUrl
};

/** What `creatorOf` needs, for queries that join the user a link was created by. */
export const creatorColumns = { creatorId: user.id, creatorName: user.name };

export function creatorOf(row: {
	creatorId: string | null;
	creatorName: string | null;
}): Creator | null {
	if (row.creatorId === null || row.creatorName === null) return null;
	return { name: row.creatorName, avatar: avatarUrl(row.creatorId) };
}

export function linkState({
	startsAt,
	expiresAt,
	maxUses,
	uses
}: Pick<typeof link.$inferSelect, 'startsAt' | 'expiresAt' | 'maxUses' | 'uses'>): LinkState {
	const now = new Date();
	if (expiresAt && now >= expiresAt) return 'expired';
	if (maxUses !== null && uses >= maxUses) return 'used up';
	if (startsAt && now < startsAt) return 'scheduled';
	return 'active';
}
