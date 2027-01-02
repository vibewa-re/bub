import { ORIGIN } from '$app/env/private';
import { hashPassword } from 'better-auth/crypto';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { nameLoggedDomain } from '#lib/server/click-store.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, folder, link, linkPath, linkTag, tag, user } from '#lib/server/db/schema.ts';
import { NO_FOLDER } from '#lib/labels.ts';
import type { Creator, LinkAddress, LinkState } from '#lib/link-options.ts';
import { canHoldLinks } from '#lib/server/domains.ts';
import { text } from '#lib/server/form.ts';
import { tagsOf } from '#lib/server/labels.ts';
import { avatarUrl } from '#lib/server/pictures.ts';
import { announceLinks } from '#lib/server/webhooks/announce.ts';
import { shortUrl } from '#lib/short-url.ts';

/** Returns the absolute http(s) URL, or null when the input is not one. */
export function parseWebUrl(input: string): string | null {
	const url = URL.parse(input.trim());
	return url && (url.protocol === 'https:' || url.protocol === 'http:') ? url.href : null;
}

/** Returns where a link can lead, which can also be an email address or a phone number, or null. */
function parseDestination(input: string): string | null {
	const url = URL.parse(input.trim());
	if (url?.protocol === 'mailto:') {
		return url.pathname || url.search ? url.href.replaceAll(' ', '%20') : null;
	}
	if (url?.protocol === 'tel:') {
		return /\d/.test(url.pathname) ? url.href.replaceAll(/ |%20/g, '') : null;
	}
	return parseWebUrl(input);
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
	const aliasDomains = data.getAll('aliasDomain');
	const folderId = optional(data, 'folder');
	return {
		destination: text(data, 'destination').trim(),
		indexable: data.has('indexable'),
		// Options that are off don't send their field.
		password: optional(data, 'password'),
		maxUses: optional(data, 'maxUses')?.trim() ?? null,
		startsAt: optional(data, 'startsAt'),
		expiresAt: optional(data, 'expiresAt'),
		expiredUrl: text(data, 'expiredUrl').trim(),
		/** Null for no folder. Undefined, like for the tags, when the form doesn't say. */
		folderId: folderId === null ? undefined : folderId === NO_FOLDER ? null : folderId,
		tagIds: optional(data, 'tags')
			?.split(',')
			.filter((id) => id !== ''),
		/** The main path comes first, then the aliases. Those without a domain are on the link's own. */
		paths: data.getAll('path').map((path, index) => {
			const domain = index > 0 ? aliasDomains[index - 1] : undefined;
			return {
				domain: typeof domain === 'string' && domain ? domain : undefined,
				path: typeof path === 'string' ? path.trim() : ''
			};
		})
	};
}

/**
 * Creates a link on a domain in the name of `userId`, which is null for an API key, or replaces
 * the settings and paths of an existing one, which also moves it to that domain. Returns the
 * link's id, or why it couldn't be saved.
 * An existing password stays if the field for a new one is empty, and so do the folder and the tags
 * if the form says nothing about them.
 */
export async function saveLink(
	domainId: string,
	target: { linkId: string } | { userId: string | null },
	form: ReturnType<typeof readLinkForm>
): Promise<{ message: string; status?: 404 | 409 } | { id: string }> {
	let linkId = 'linkId' in target ? target.linkId : null;

	const destination = parseDestination(form.destination);
	if (!destination)
		return { message: 'Enter a destination that starts with http://, https://, mailto: or tel:.' };

	if (!form.paths[0]?.path) return { message: 'Enter a path, or / for the domain itself.' };
	/** By domain and path, so that repeated ones count once. */
	const paths = new Map<string, { domainId: string; path: string }>();
	for (const { domain = domainId, path: input } of form.paths) {
		if (!input) continue;
		const path = parsePath(input);
		if (path === null) return { message: `${input} can't be used as a path.` };
		const key = `${domain}/${path}`;
		if (!paths.has(key)) paths.set(key, { domainId: domain, path });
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

	const tagIds = form.tagIds && [...new Set(form.tagIds)];

	const settings = {
		destination,
		indexable: form.indexable,
		maxUses,
		startsAt,
		expiresAt,
		expiredUrl,
		...(form.folderId !== undefined && { folderId: form.folderId }),
		// Left out to keep the current one.
		...(form.password !== '' && { password: form.password && (await hashPassword(form.password)) })
	};

	return db.transaction((tx) => {
		// Hashing a password takes a moment, in which someone else may have deleted either.
		const exists = linkId
			? tx.select({ id: link.id }).from(link).where(eq(link.id, linkId)).get()
			: true;
		const own = tx
			.select({ organizationId: domain.organizationId })
			.from(domain)
			.where(eq(domain.id, domainId))
			.get();
		if (!exists || !own) {
			return { status: 404, message: `This ${linkId ? 'link' : 'domain'} was not found.` };
		}

		const domainIds = [...new Set([...paths.values()].map(({ domainId }) => domainId))];
		const usable = tx
			.select({ id: domain.id })
			.from(domain)
			.where(and(inArray(domain.id, domainIds), canHoldLinks(own.organizationId)))
			.all();
		if (usable.length < domainIds.length) {
			return { message: 'Choose a domain that can have links.' };
		}

		if (form.folderId != null) {
			const found = tx
				.select({ id: folder.id })
				.from(folder)
				.where(and(eq(folder.id, form.folderId), eq(folder.organizationId, own.organizationId)))
				.get();
			if (!found) return { message: "This folder doesn't exist anymore. Choose another one." };
		}
		if (tagIds?.length) {
			const found = tx
				.select({ id: tag.id })
				.from(tag)
				.where(and(inArray(tag.id, tagIds), eq(tag.organizationId, own.organizationId)))
				.all();
			if (found.length < tagIds.length) {
				return { message: "One of the tags doesn't exist anymore. Reload the page and try again." };
			}
		}

		const taken = tx
			.select({ domainId: linkPath.domainId, hostname: domain.hostname, path: linkPath.path })
			.from(linkPath)
			.innerJoin(domain, eq(domain.id, linkPath.domainId))
			.where(
				and(
					inArray(linkPath.domainId, domainIds),
					inArray(
						linkPath.path,
						[...paths.values()].map(({ path }) => path)
					),
					linkId ? ne(linkPath.linkId, linkId) : undefined
				)
			)
			.all()
			// The path may only be taken on another domain than the one it is wanted on.
			.find(({ domainId, path }) => paths.has(`${domainId}/${path}`));
		if (taken) {
			return {
				status: 409,
				message: `${taken.hostname}/${taken.path} already belongs to another link.`
			};
		}

		if (linkId) {
			// Old clicks without a hostname were on the domain that the link is about to leave.
			const before = tx
				.select({ domainId: link.domainId, hostname: domain.hostname })
				.from(link)
				.innerJoin(domain, eq(domain.id, link.domainId))
				.where(eq(link.id, linkId))
				.get()!;
			if (before.domainId !== domainId) {
				nameLoggedDomain(linkId, before.hostname);
			}
			tx.update(link)
				// A limit that is turned on again starts counting from zero.
				.set({ domainId, ...settings, uses: maxUses === null ? 0 : sql`${link.uses}` })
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
			.values(
				[...paths.values()].map((address, position) => ({ ...address, linkId: linkId!, position }))
			)
			.run();
		if (tagIds) {
			tx.delete(linkTag).where(eq(linkTag.linkId, linkId)).run();
			if (tagIds.length > 0) {
				tx.insert(linkTag)
					.values(tagIds.map((tagId) => ({ linkId: linkId!, tagId })))
					.run();
			}
		}
		const event = 'linkId' in target ? 'link.updated' : 'link.created';
		announceLinks(own.organizationId, event, [linkId]);
		return { id: linkId };
	});
}

const hasPassword = (linkId: string) =>
	db.select({ password: link.password }).from(link).where(eq(link.id, linkId)).get()?.password !=
	null;

/** Where each of the links can be opened: at its main address first, then at its aliases. */
export function addressesOf(linkIds: string[]): Map<string, LinkAddress[]> {
	const rows = db
		.select({
			linkId: linkPath.linkId,
			domainId: linkPath.domainId,
			hostname: domain.hostname,
			path: linkPath.path
		})
		.from(linkPath)
		.innerJoin(domain, eq(domain.id, linkPath.domainId))
		.where(inArray(linkPath.linkId, linkIds))
		.orderBy(asc(linkPath.position))
		.all();
	const addresses = new Map<string, LinkAddress[]>();
	for (const { linkId, ...address } of rows) {
		const known = addresses.get(linkId);
		if (known) known.push(address);
		else addresses.set(linkId, [address]);
	}
	return addresses;
}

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
	archivedAt,
	startsAt,
	expiresAt,
	maxUses,
	uses
}: Pick<
	typeof link.$inferSelect,
	'archivedAt' | 'startsAt' | 'expiresAt' | 'maxUses' | 'uses'
>): LinkState {
	if (archivedAt) return 'archived';
	const now = new Date();
	if (expiresAt && now >= expiresAt) return 'expired';
	if (maxUses !== null && uses >= maxUses) return 'used up';
	if (startsAt && now < startsAt) return 'scheduled';
	return 'active';
}

/** What `showLinks` needs to know of each link. */
export const shownColumns = {
	id: link.id,
	domainId: link.domainId,
	destination: link.destination,
	...linkOptions,
	folderId: link.folderId,
	archivedAt: link.archivedAt,
	createdAt: link.createdAt
};

type ShownRow = Pick<
	typeof link.$inferSelect,
	Exclude<keyof typeof shownColumns, 'hasPassword'>
> & { hasPassword: boolean };

const iso = (moment: Date | null) => moment?.toISOString() ?? null;

/** Links as programs get them, from the API and through webhooks, except for their clicks. */
export function showLinks(rows: ShownRow[]) {
	const ids = rows.map(({ id }) => id);
	const addresses = addressesOf(ids);
	const tags = tagsOf(ids);

	return rows.map(({ archivedAt, ...row }) => {
		const [main, ...aliases] = addresses.get(row.id) ?? [];
		const state = linkState({ archivedAt, ...row });
		return {
			...row,
			url: main ? shortUrl(ORIGIN, main.hostname, main.path) : '',
			path: main?.path ?? '',
			aliases: aliases.map(({ domainId, hostname, path }) => ({
				domainId,
				path,
				url: shortUrl(ORIGIN, hostname, path)
			})),
			startsAt: iso(row.startsAt),
			expiresAt: iso(row.expiresAt),
			archived: archivedAt !== null,
			state: state === 'used up' ? ('used_up' as const) : state,
			tagIds: (tags.get(row.id) ?? []).map(({ id }) => id),
			createdAt: row.createdAt.toISOString()
		};
	});
}
